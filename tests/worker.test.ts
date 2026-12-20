// Runs against the real database in .env. It uses its own students and a pretend
// time in 2030, so the running app never picks these rows up, then deletes them.
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { afterAll, expect, test } from "vitest";
import { prisma } from "../lib/db";
import { runTick } from "../lib/worker";

const ids: string[] = [];
const ist = (time: string, day = "07") => new Date(`2030-01-${day}T${time}:00+05:30`);
const later = (date: Date, minutes: number) => new Date(date.getTime() + minutes * 60_000);

/** A student with one job: send the parent a welcome message at `at`. */
async function setup(phone: string, at: Date) {
  const student = await prisma.student.create({ data: { parentPhone: phone, stageEnteredAt: at, createdAt: at } });
  ids.push(student.id);
  await prisma.job.create({
    data: {
      type: "send_message",
      dedupeKey: `test:${randomUUID()}`,
      payload: { recipient: "PARENT", templateKey: "welcome" },
      studentId: student.id,
      runAt: at,
      createdAt: at,
    },
  });
  return student.id;
}

const tick = (studentId: string, at: Date, afterSend?: () => void) =>
  runTick({ studentIds: [studentId], clock: async () => at, afterSend });

async function read(studentId: string) {
  const student = await prisma.student.findUniqueOrThrow({ where: { id: studentId } });
  const messages = await prisma.notification.findMany({
    where: { studentId },
    include: { attempts: { orderBy: { attemptNo: "asc" } } },
  });
  const delivered = await prisma.mockProviderDelivery.findMany({ where: { notificationId: { in: messages.map((m) => m.id) } } });
  const tries = (messages[0]?.attempts ?? []).map((a) => `${a.channel} ${a.status}`);
  return { student, messages, delivered, tries };
}

/** Tick every 16 minutes until the message is sent or given up. */
async function runToEnd(studentId: string, start: Date) {
  let at = start;
  for (let i = 0; i < 10; i++, at = later(at, 16)) {
    await tick(studentId, at);
    if ((await read(studentId)).messages[0].status !== "PENDING") return;
  }
}

afterAll(async () => {
  const where = { studentId: { in: ids } };
  const messages = await prisma.notification.findMany({ where, select: { id: true } });
  await prisma.mockProviderDelivery.deleteMany({ where: { notificationId: { in: messages.map((m) => m.id) } } });
  await prisma.deliveryAttempt.deleteMany({ where: { notification: where } });
  await prisma.notification.deleteMany({ where });
  await prisma.job.deleteMany({ where });
  await prisma.studentEvent.deleteMany({ where });
  await prisma.student.deleteMany({ where: { id: { in: ids } } });
  await prisma.$disconnect();
});

test("two workers on one due job send one message", async () => {
  const id = await setup("+919800000001", ist("12:00"));
  await Promise.all([tick(id, ist("12:00")), tick(id, ist("12:00"))]);
  await tick(id, ist("12:01"));
  const { messages, delivered, tries } = await read(id);
  expect(messages).toHaveLength(1);
  expect(delivered).toHaveLength(1);
  expect(tries).toEqual(["WHATSAPP DELIVERED"]);
});

test("crash after sending: retried after 5 minutes, delivered once", async () => {
  const id = await setup("+919800000002", ist("12:00"));
  const crash = () => {
    throw new Error("crash");
  };
  await expect(tick(id, ist("12:00"), crash)).rejects.toThrow("crash");
  expect((await read(id)).messages[0].status).toBe("SENDING");

  await tick(id, ist("12:04")); // too early to call it stuck
  expect((await read(id)).messages[0].status).toBe("SENDING");

  await tick(id, ist("12:06"));
  const { messages, delivered, tries } = await read(id);
  expect(messages[0].status).toBe("SENT");
  expect(delivered).toHaveLength(1);
  expect(tries).toEqual(["WHATSAPP ABANDONED", "WHATSAPP DELIVERED"]);
});

test("phone ending 0000: WhatsApp fails 4 times, then SMS is sent", async () => {
  const id = await setup("+919800000000", ist("12:00"));
  await runToEnd(id, ist("12:00"));
  const { student, messages, tries } = await read(id);
  expect(tries).toEqual([...Array(4).fill("WHATSAPP FAILED"), "SMS DELIVERED"]);
  expect(messages[0].status).toBe("SENT");
  expect(student.needsAttention).toBe(false);
});

test("phone ending 9999: both fail and the student is flagged", async () => {
  const id = await setup("+919800009999", ist("12:00"));
  await runToEnd(id, ist("12:00"));
  const { student, messages, tries } = await read(id);
  expect(tries).toEqual([...Array(4).fill("WHATSAPP FAILED"), ...Array(4).fill("SMS FAILED")]);
  expect(messages[0].status).toBe("FAILED");
  expect(student.needsAttention).toBe(true);
  expect(student.attentionReason).toContain("Could not reach PARENT");
});

test("a message due at 21:30 waits for 08:00", async () => {
  const id = await setup("+919800000003", ist("21:30"));
  await tick(id, ist("21:30"));
  const night = await read(id);
  expect(night.delivered).toHaveLength(0);
  expect(night.messages[0].nextAttemptAt).toEqual(ist("08:00", "08"));

  await tick(id, ist("08:00", "08"));
  expect((await read(id)).delivered).toHaveLength(1);
});
