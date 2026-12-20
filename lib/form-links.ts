// RULE 8: a form link holds a random 32-byte token. We save only its SHA-256 hash,
// so a leaked database gives nobody a working link. Valid for 72 hours, used once.

import { createHash, randomBytes } from "node:crypto";
import { now } from "./clock";
import { prisma } from "./db";
import { changeStage } from "./stages";

export const APP_URL = process.env.APP_URL ?? "http://localhost:3000";
const VALID_MS = 72 * 60 * 60_000;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export async function createFormLink(studentId: string, at: Date): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await prisma.formToken.create({
    data: { studentId, tokenHash: hash(token), expiresAt: new Date(at.getTime() + VALID_MS), createdAt: at },
  });
  return `${APP_URL}/onboard/${token}`;
}

export type LinkState = "open" | "used" | "expired" | "invalid";

export async function checkFormLink(token: string, time?: Date): Promise<LinkState> {
  const at = time ?? (await now());
  const row = await prisma.formToken.findUnique({ where: { tokenHash: hash(token) }, include: { student: true } });
  if (!row) return "invalid";
  if (row.usedAt || row.student.stage !== "FORM_PENDING") return "used";
  return row.expiresAt > at ? "open" : "expired";
}

export type FormDetails = { studentName: string; studentPhone: string; studentEmail?: string; grade: string };

/** Returns "open" when the form was saved, otherwise why it was not. */
export async function submitForm(token: string, details: FormDetails, time?: Date): Promise<LinkState> {
  const at = time ?? (await now());
  const state = await checkFormLink(token, at);
  if (state !== "open") return state;

  return prisma.$transaction(
    async (tx) => {
      const { studentId } = await tx.formToken.findUniqueOrThrow({ where: { tokenHash: hash(token) } });
      // A parent has several links (phone, email, reminders). The stage check lets
      // only one submission through, then every link is closed.
      const move = { studentId, from: "FORM_PENDING", to: "APP_LOGIN_PENDING", actor: "parent" } as const;
      if (!(await changeStage(tx, { ...move, details: { ...details, formData: details } }, at))) return "used";
      await tx.formToken.updateMany({ where: { studentId, usedAt: null }, data: { usedAt: at } });
      return "open";
    },
    { maxWait: 10_000, timeout: 20_000 },
  );
}
