// The student's journey: FORM_PENDING -> APP_LOGIN_PENDING -> ACTIVE.
// Entering a stage sends its first messages. Reminders follow until the student
// moves on. After the last reminder, a staff member (CRO) is asked to call.

import type { EngineConfig, Job, Prisma, RecipientRole, Stage } from "@/generated/prisma/client";
import { now } from "./clock";
import { prisma } from "./db";
import { queueMessage } from "./outbox";
import { nextAllowedSend } from "./quiet-hours";

type Tx = Prisma.TransactionClient;
export type Config = Omit<EngineConfig, "id">;
export type Handler = (tx: Tx, job: Job, at: Date, config: Config) => Promise<void>;
type Send = [RecipientRole, string]; // who, which template

const PLAN: Partial<Record<Stage, { waitingFor: string; first: Send[]; reminder: Send[] }>> = {
  FORM_PENDING: {
    waitingFor: "the onboarding form",
    first: [["PARENT", "form_link"], ["CRO", "cro_new_student"]],
    reminder: [["PARENT", "form_reminder"], ["CRO", "cro_reminder"]],
  },
  APP_LOGIN_PENDING: {
    waitingFor: "the first app login",
    first: [["PARENT", "app_link"], ["STUDENT", "app_link"]],
    reminder: [["PARENT", "app_reminder"], ["STUDENT", "app_reminder"], ["CRO", "cro_reminder"]],
  },
};

export async function flagStudent(tx: Tx, studentId: string, reason: string, at: Date) {
  // Appends in SQL, so two failures at the same moment keep both reasons.
  const changed = await tx.$executeRaw`UPDATE students SET needs_attention = true,
    attention_reason = concat_ws('. ', attention_reason, ${reason}::text)
    WHERE id = ${studentId} AND (NOT needs_attention OR position(${reason}::text in coalesce(attention_reason, '')) = 0)`;
  if (changed) await tx.studentEvent.create({ data: { studentId, type: "attention.flagged", data: { reason }, createdAt: at } });
}

// ───────────── Moving between stages ─────────────

export async function queueStageStart(tx: Tx, studentId: string, stage: Stage, at: Date) {
  if (!PLAN[stage]) return;
  await tx.job.create({
    data: { type: "start_stage", dedupeKey: `start:${studentId}:${stage}`, payload: { stage }, studentId, runAt: at, createdAt: at },
  });
}

/** RULE 4: moves only if the student is still in `from`. Returns false if not. */
export async function changeStage(
  tx: Tx,
  move: { studentId: string; from: Stage; to: Stage; actor: string; details?: Prisma.StudentUpdateManyMutationInput },
  at: Date,
): Promise<boolean> {
  const { studentId, from, to, actor, details } = move;
  const moved = await tx.student.updateMany({
    where: { id: studentId, stage: from },
    data: { ...details, stage: to, stageEnteredAt: at },
  });
  if (moved.count === 0) return false;

  await tx.studentEvent.create({ data: { studentId, type: "stage.changed", fromStage: from, toStage: to, actor, createdAt: at } });
  await tx.job.updateMany({
    where: { studentId, status: "PENDING", type: { in: ["start_stage", "reminder"] } },
    data: { status: "CANCELLED" },
  });
  await tx.notification.updateMany({ where: { studentId, status: "PENDING", stage: from }, data: { status: "CANCELLED" } });
  await queueStageStart(tx, studentId, to, at);
  return true;
}

export type LoginResult = "logged_in" | "already_active" | "form_pending" | "not_found";

/** The first login is our proof that the app is installed. Repeats change nothing. */
export async function firstLogin(studentId: string, time?: Date): Promise<LoginResult> {
  const at = time ?? (await now());
  return prisma.$transaction(
    async (tx) => {
      const move = { studentId, from: "APP_LOGIN_PENDING", to: "ACTIVE", actor: "student" } as const;
      if (await changeStage(tx, move, at)) return "logged_in";
      const student = await tx.student.findUnique({ where: { id: studentId } });
      if (!student) return "not_found";
      return student.stage === "ACTIVE" ? "already_active" : "form_pending";
    },
    { maxWait: 10_000, timeout: 20_000 },
  );
}

// ───────────── Jobs the worker runs ─────────────

const plusGap = (from: Date, config: Config) =>
  nextAllowedSend(new Date(nextAllowedSend(from, config).getTime() + config.reminderGapMinutes * 60_000), config);

async function queueReminder(tx: Tx, studentId: string, stage: Stage, n: number, at: Date, config: Config) {
  await tx.job.createMany({
    data: [{
      type: "reminder",
      dedupeKey: `reminder:${studentId}:${stage}:${n}`,
      payload: { stage, n },
      studentId,
      runAt: plusGap(at, config),
      createdAt: at,
    }],
    skipDuplicates: true,
  });
}

/** The student and the plan for this job, or null if the student has moved on. */
async function current(tx: Tx, job: Job) {
  const payload = job.payload as { stage: Stage; n?: number };
  const student = await tx.student.findUniqueOrThrow({ where: { id: job.studentId! } });
  const plan = PLAN[payload.stage];
  return plan && student.stage === payload.stage ? { student, plan, stage: payload.stage, n: payload.n ?? 0 } : null;
}

export const startStage: Handler = async (tx, job, at, config) => {
  const now = await current(tx, job);
  if (!now) return;
  for (const [recipient, templateKey] of now.plan.first) {
    if (recipient === "CRO" && !now.student.croId) continue;
    const message = { studentId: now.student.id, recipient, templateKey, stage: now.stage, dedupeKey: `${job.dedupeKey}:${recipient}` };
    await queueMessage(tx, message, at, config);
  }
  await queueReminder(tx, now.student.id, now.stage, 1, at, config);
};

/** Reminder n. One past the last reminder sends nothing to the family: it escalates. */
export const sendReminder: Handler = async (tx, job, at, config) => {
  const now = await current(tx, job);
  if (!now) return;
  const { student, plan, stage, n } = now;

  // The gap counts from when the last message really went out, not from when it was
  // planned. So after a delay or a night, reminders never pile up.
  const family = { studentId: student.id, stage, recipient: { not: "CRO" as const } };
  const waiting = await tx.notification.findFirst({ where: { ...family, status: { in: ["PENDING", "SENDING"] } } });
  const last = await tx.notification.findFirst({ where: { ...family, status: "SENT" }, orderBy: { sentAt: "desc" } });
  let due = nextAllowedSend(at, config);
  if (last && plusGap(last.sentAt!, config) > due) due = plusGap(last.sentAt!, config);
  if (waiting) due = plusGap(waiting.nextAttemptAt > at ? waiting.nextAttemptAt : at, config);
  if (due > at) {
    await tx.job.update({ where: { id: job.id }, data: { status: "PENDING", runAt: due, attempts: 0 } });
    return;
  }

  const finished = n > config.maxReminders;
  const variables = { n: String(finished ? n - 1 : n), waiting_for: plan.waitingFor };
  const send = async (recipient: RecipientRole, templateKey: string, key: string) => {
    if (recipient === "CRO" && !student.croId) return;
    await queueMessage(tx, { studentId: student.id, recipient, templateKey, variables, stage, dedupeKey: `${job.dedupeKey}:${key}` }, at, config);
  };

  // Escalation rules are rows staff can edit. The last step also runs any rule set
  // beyond the maximum, so lowering the maximum never loses the escalation.
  const rules = await tx.escalationRule.findMany({
    where: { stage, enabled: true, afterReminders: finished ? { gte: n - 1 } : n - 1 },
  });
  for (const rule of rules) {
    if (rule.notifyRole && rule.templateKey) await send(rule.notifyRole, rule.templateKey, `rule:${rule.id}`);
    if (rule.flagAttention) await flagStudent(tx, student.id, `No response after ${n - 1} reminders, waiting for ${plan.waitingFor}`, at);
  }
  if (finished) return;

  for (const [recipient, templateKey] of plan.reminder) await send(recipient, templateKey, recipient);
  await queueReminder(tx, student.id, stage, n + 1, at, config);
};
