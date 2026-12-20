// One "tick" of the worker: put stuck work back in line, run due jobs (which write
// messages to the outbox), then send due messages.
//
// RULE 5: rows are claimed with FOR UPDATE SKIP LOCKED, so two workers never take
// the same one. A crash leaves a row RUNNING/SENDING; after 5 minutes it goes back.
// RULE 6: WhatsApp, 3 retries (1, 5, 15 min), then SMS. Every attempt is saved.

import { randomUUID } from "node:crypto";
import { type Job, Prisma, type RecipientRole } from "@/generated/prisma/client";
import { now } from "./clock";
import { prisma } from "./db";
import { APP_URL, createFormLink } from "./form-links";
import { queueMessage } from "./outbox";
import { deliver } from "./provider";
import { nextAllowedSend } from "./quiet-hours";
import { type Config, type Handler, flagStudent, startStage, sendReminder } from "./stages";

const RETRY_MINUTES = [1, 5, 15];
const STUCK_MS = 5 * 60_000;
const BATCH = 50;
const TX = { maxWait: 10_000, timeout: 20_000 };

export type TickOptions = {
  /** Tests pass their own time. The app always uses lib/clock.ts. */
  clock?: () => Promise<Date>;
  /** Tests limit the tick to their own students. */
  studentIds?: string[];
  /** Tests throw here to imitate a crash after sending, before saving "sent". */
  afterSend?: () => void;
};

const DEFAULTS: Config = {
  timezone: "Asia/Kolkata",
  quietStartMinute: 1200,
  quietEndMinute: 480,
  reminderGapMinutes: 240,
  maxReminders: 3,
};

const retryAt = (at: Date, failures: number) => new Date(at.getTime() + RETRY_MINUTES[failures - 1] * 60_000);

// ───────────── Crash recovery ─────────────

async function recoverStuck(at: Date, studentIds?: string[]) {
  const stale = { lockedAt: { lt: new Date(at.getTime() - STUCK_MS) }, studentId: studentIds && { in: studentIds } };
  const free = { lockedAt: null, lockedBy: null };
  await prisma.job.updateMany({ where: { ...stale, status: "RUNNING" }, data: { ...free, status: "PENDING" } });
  await prisma.$transaction(async (tx) => {
    await tx.deliveryAttempt.updateMany({
      where: { status: "STARTED", notification: { ...stale, status: "SENDING" } },
      data: { status: "ABANDONED", finishedAt: at },
    });
    await tx.notification.updateMany({ where: { ...stale, status: "SENDING" }, data: { ...free, status: "PENDING" } });
  }, TX);
}

// ───────────── Claiming ─────────────

/** Skips paused students; optionally only the given ones. */
function allowed(studentIds?: string[]) {
  const scope = studentIds ? Prisma.sql`AND student_id IN (${Prisma.join(studentIds)})` : Prisma.empty;
  return Prisma.sql`${scope} AND NOT EXISTS (SELECT 1 FROM students s WHERE s.id = student_id AND s.paused)`;
}

async function claimJob(at: Date, worker: string, studentIds?: string[]): Promise<Job | null> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    UPDATE jobs SET status = 'RUNNING', locked_at = ${at}, locked_by = ${worker}, attempts = attempts + 1
    WHERE id = (SELECT id FROM jobs WHERE status = 'PENDING' AND run_at <= ${at} ${allowed(studentIds)}
                ORDER BY run_at LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING id`;
  return rows[0] ? prisma.job.findUnique({ where: { id: rows[0].id } }) : null;
}

async function claimNotification(at: Date, worker: string, studentIds?: string[]) {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    UPDATE notifications SET status = 'SENDING', locked_at = ${at}, locked_by = ${worker}
    WHERE id = (SELECT id FROM notifications WHERE status = 'PENDING' AND next_attempt_at <= ${at} ${allowed(studentIds)}
                ORDER BY next_attempt_at LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING id`;
  return rows[0] ? prisma.notification.findUnique({ where: { id: rows[0].id }, include: { attempts: true, student: true } }) : null;
}

// ───────────── Jobs ─────────────

const handlers: Record<string, Handler> = {
  start_stage: startStage,
  reminder: sendReminder,
  async send_message(tx, job, at, config) {
    const p = job.payload as { recipient: RecipientRole; templateKey: string; variables?: Record<string, string> };
    await queueMessage(tx, { ...p, studentId: job.studentId!, dedupeKey: job.dedupeKey }, at, config);
  },
};

async function runJob(job: Job, at: Date, config: Config) {
  const mine = { id: job.id, status: "RUNNING" as const, lockedBy: job.lockedBy };
  try {
    // The job's work and "DONE" are saved together: a crash in between saves neither.
    await prisma.$transaction(async (tx) => {
      const done = await tx.job.updateMany({ where: mine, data: { status: "DONE", lockedAt: null, lockedBy: null } });
      if (done.count === 0) return; // taken back from us as stuck
      const handler = handlers[job.type];
      if (!handler) throw new Error(`unknown job type ${job.type}`);
      await handler(tx, job, at, config);
    }, TX);
  } catch (error) {
    const lastError = error instanceof Error ? error.message : String(error);
    const final = job.attempts > RETRY_MINUTES.length;
    await prisma.$transaction(async (tx) => {
      const saved = await tx.job.updateMany({
        where: mine,
        data: {
          status: final ? "FAILED" : "PENDING",
          runAt: final ? undefined : retryAt(at, job.attempts),
          lastError,
          lockedAt: null,
          lockedBy: null,
        },
      });
      if (saved.count && final && job.studentId) await flagStudent(tx, job.studentId, `Job ${job.type} failed: ${lastError}`, at);
    }, TX);
  }
}

// ───────────── Messages ─────────────

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in values)) throw new Error(`template needs {{${key}}} and the message has no value for it`);
    return values[key];
  });

type Claimed = NonNullable<Awaited<ReturnType<typeof claimNotification>>>;

/** Everything a template may use. Looked up at the moment of sending. */
async function templateValues(n: Claimed, template: string, at: Date): Promise<Record<string, string>> {
  const s = n.student;
  const values: Record<string, string> = {
    parent_name: s.parentName ?? "the parent",
    parent_phone: s.parentPhone,
    student_name: s.studentName ?? "the student",
    app_link: `${APP_URL}/app/${s.id}`,
    ...(n.variables as Record<string, string>),
  };
  // RULE 8: only the hash is saved, so each try makes a fresh link. Parents only.
  if (n.recipient === "PARENT" && template.includes("{{form_link}}")) values.form_link = await createFormLink(s.id, at);
  return values;
}

async function sendNotification(n: Claimed, at: Date, config: Config, afterSend?: () => void) {
  const mine = { id: n.id, status: "SENDING" as const, lockedBy: n.lockedBy };
  const free = { lockedAt: null, lockedBy: null };

  // The parent filled the form while this was waiting: do not chase them for it.
  if (n.stage && n.stage !== n.student.stage) {
    await prisma.notification.updateMany({ where: mine, data: { ...free, status: "CANCELLED" } });
    return;
  }

  // RULE 2 is checked at the moment of sending, so retries obey it too.
  const allowedAt = nextAllowedSend(at, config);
  if (allowedAt > at) {
    await prisma.notification.updateMany({ where: mine, data: { ...free, status: "PENDING", nextAttemptAt: allowedAt } });
    return;
  }

  // Save "I am about to try" before trying.
  const attempt = await prisma.deliveryAttempt.create({
    data: { notificationId: n.id, attemptNo: n.attempts.length + 1, channel: n.channel, startedAt: at },
  });

  let error: string | null = null;
  try {
    const template = await prisma.messageTemplate.findUnique({ where: { key_channel: { key: n.templateKey, channel: n.channel } } });
    if (!template) throw new Error(`no ${n.channel} template called ${n.templateKey}`);
    const values = await templateValues(n, template.body, at);
    const subject = template.subject && fill(template.subject, values);
    await deliver({ notificationId: n.id, channel: n.channel, toAddress: n.toAddress, subject, body: fill(template.body, values) }, at);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  afterSend?.();

  await prisma.$transaction(async (tx) => {
    const finishAttempt = () =>
      tx.deliveryAttempt.update({ where: { id: attempt.id }, data: { status: error ? "FAILED" : "DELIVERED", error, finishedAt: at } });

    if (!error) {
      const saved = await tx.notification.updateMany({ where: mine, data: { ...free, status: "SENT", sentAt: at, lastError: null } });
      if (saved.count) await finishAttempt();
      return;
    }

    const failures = 1 + n.attempts.filter((a) => a.channel === n.channel).length;
    const retry = failures <= RETRY_MINUTES.length;
    const toSms = !retry && n.channel === "WHATSAPP";
    const data = retry
      ? { status: "PENDING" as const, nextAttemptAt: nextAllowedSend(retryAt(at, failures), config) }
      : toSms
        ? { status: "PENDING" as const, channel: "SMS" as const, nextAttemptAt: at }
        : { status: "FAILED" as const };
    const saved = await tx.notification.updateMany({ where: mine, data: { ...free, ...data, lastError: error } });
    if (!saved.count) return;
    await finishAttempt();
    if (data.status === "FAILED") {
      await flagStudent(tx, n.studentId, `Could not reach ${n.recipient} by ${n.lane.toLowerCase()}`, at);
    }
  }, TX);
}

// ───────────── The tick ─────────────

export async function runTick({ clock = now, studentIds, afterSend }: TickOptions = {}) {
  const worker = randomUUID();
  const config = (await prisma.engineConfig.findUnique({ where: { id: 1 } })) ?? DEFAULTS;
  await recoverStuck(await clock(), studentIds);

  let jobs = 0;
  for (; jobs < BATCH; jobs++) {
    const at = await clock();
    const job = await claimJob(at, worker, studentIds);
    if (!job) break;
    await runJob(job, at, config);
  }

  let messages = 0;
  for (; messages < BATCH; messages++) {
    const at = await clock();
    const notification = await claimNotification(at, worker, studentIds);
    if (!notification) break;
    await sendNotification(notification, at, config, afterSend);
  }
  return { jobs, messages };
}
