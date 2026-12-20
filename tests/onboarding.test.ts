// Payment to first login, on the real database with a pretend time in 2030.
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { afterAll, expect, test } from "vitest";
import { prisma } from "../lib/db";
import { checkFormLink, submitForm } from "../lib/form-links";
import { firstLogin } from "../lib/stages";
import { handleTrigger } from "../lib/triggers";
import { runTick } from "../lib/worker";
import { cleanUp, ist } from "./helpers";

const ids: string[] = [];
afterAll(() => cleanUp(ids));

const child = { studentName: "Test Student", studentPhone: "+919800000055", grade: "10" };
const tick = (id: string, at: Date) => runTick({ studentIds: [id], clock: async () => at });

/** The same payment twice at once, then the first tick. */
async function pay(at: Date) {
  const payment = {
    key: `razorpay:test_${randomUUID()}`,
    source: "RAZORPAY" as const,
    payload: {},
    parentPhone: `+9197${String(Math.random()).slice(2, 9)}1`,
    parentEmail: "parent@example.com",
  };
  const results = await Promise.all([handleTrigger(payment, at), handleTrigger(payment, at)]);
  const id = results[0].studentId!;
  ids.push(id);
  expect(results.map((r) => r.outcome).sort()).toEqual(["created", "duplicate"]);
  await tick(id, at);
  return id;
}

/** "PARENT form_link WHATSAPP" for every message that went out, sorted. */
async function sent(studentId: string) {
  const rows = await prisma.notification.findMany({ where: { studentId, status: "SENT" } });
  return rows.map((r) => `${r.recipient} ${r.templateKey} ${r.channel}`).sort();
}

async function formTokens(studentId: string) {
  const rows = await prisma.notification.findMany({ where: { studentId, templateKey: "form_link" } });
  const delivered = await prisma.mockProviderDelivery.findMany({ where: { notificationId: { in: rows.map((r) => r.id) } } });
  return delivered.map((d) => d.body.split("/onboard/")[1]);
}

const stage = async (id: string) => (await prisma.student.findUniqueOrThrow({ where: { id } })).stage;

test("payment to first login", async () => {
  const id = await pay(ist("12:00"));
  expect(await sent(id)).toEqual([
    "CRO cro_new_student EMAIL",
    "CRO cro_new_student WHATSAPP",
    "PARENT form_link EMAIL",
    "PARENT form_link WHATSAPP",
  ]);

  // Both links are submitted at the same moment: one wins.
  const tokens = await formTokens(id);
  expect(tokens).toHaveLength(2);
  expect(JSON.stringify(await prisma.formToken.findMany({ where: { studentId: id } }))).not.toContain(tokens[0]);
  expect(await firstLogin(id, ist("12:05"))).toBe("form_pending");
  const results = await Promise.all(tokens.map((t) => submitForm(t, child, ist("12:10"))));
  expect(results.sort()).toEqual(["open", "used"]);
  for (const token of tokens) expect(await checkFormLink(token, ist("12:11"))).toBe("used");
  expect(await stage(id)).toBe("APP_LOGIN_PENDING");
  expect(await prisma.job.count({ where: { studentId: id, type: "reminder", status: "PENDING" } })).toBe(0);

  await tick(id, ist("12:12"));
  const afterForm = await sent(id);
  expect(afterForm.filter((m) => m.includes("app_link"))).toEqual([
    "PARENT app_link EMAIL",
    "PARENT app_link WHATSAPP",
    "STUDENT app_link WHATSAPP",
  ]);

  expect(await firstLogin(id, ist("13:00"))).toBe("logged_in");
  expect(await firstLogin(id, ist("13:01"))).toBe("already_active");
  expect(await stage(id)).toBe("ACTIVE");
  await tick(id, ist("12:00", "09")); // two days later: no more chasing
  expect(await sent(id)).toEqual(afterForm);
});

test("paid 17:30: reminders at 08:00, 12:00, 16:00, then the CRO is asked to call", async () => {
  const id = await pay(ist("17:30"));
  const reminders = async () => (await sent(id)).filter((m) => m === "PARENT form_reminder WHATSAPP").length;

  await tick(id, ist("21:30"));
  expect(await reminders()).toBe(0);
  const times = [["07:59", 0], ["08:00", 1], ["08:01", 1], ["11:59", 1], ["12:00", 2], ["16:00", 3], ["20:00", 3]] as const;
  for (const [time, count] of times) {
    await tick(id, ist(time, "08"));
    expect(await reminders(), time).toBe(count);
  }
  expect(await sent(id)).not.toContain("CRO cro_call WHATSAPP");

  await tick(id, ist("08:00", "09"));
  expect(await reminders()).toBe(3);
  expect(await sent(id)).toContain("CRO cro_call WHATSAPP");
  const student = await prisma.student.findUniqueOrThrow({ where: { id } });
  expect(student.attentionReason).toContain("No response after 3 reminders");
});

test("a link stops working after 72 hours", async () => {
  const id = await pay(ist("12:00"));
  const [token] = await formTokens(id);
  expect(await checkFormLink(token, ist("11:59", "10"))).toBe("open");
  expect(await submitForm(token, child, ist("12:00", "10"))).toBe("expired");
  expect(await checkFormLink("made-up", ist("12:00"))).toBe("invalid");
  expect(await stage(id)).toBe("FORM_PENDING");
});
