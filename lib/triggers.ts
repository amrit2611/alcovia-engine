// RULE 3: a payment or a trial creates one student, however often it arrives.
// Both the Razorpay webhook and the admin "Grant trial" button end up here.

import type { Prisma, TriggerSource } from "@/generated/prisma/client";
import { now } from "./clock";
import { prisma } from "./db";
import { queueStageStart } from "./stages";

export type TriggerInput = {
  key: string; // "razorpay:<payment_id>" or "trial:<request_id>"
  source: TriggerSource;
  payload: Prisma.InputJsonValue;
  parentPhone: string; // already normalised
  parentName?: string;
  parentEmail?: string;
  /** Explicit references a payment can carry. Nothing else links it to a trial. */
  studentRef?: string;
  trialRef?: string;
};

export type TriggerResult = {
  outcome: "created" | "linked" | "duplicate";
  studentId: string | null;
  flagged: boolean;
};

/** "98765 43210", "09876543210" and "+919876543210" are the same phone. */
export function normalisePhone(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const digits = raw.replace(/\D/g, "");
  if (raw.trim().startsWith("+")) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  const local = digits.replace(/^0/, "");
  if (local.length === 10) return `+91${local}`;
  if (local.length === 12 && local.startsWith("91")) return `+${local}`;
  return null;
}

export async function handleTrigger(input: TriggerInput, time?: Date): Promise<TriggerResult> {
  const at = time ?? (await now()); // tests pass their own time

  return prisma.$transaction(
    async (tx) => {
      // The lock: INSERT ... ON CONFLICT DO NOTHING on the unique key. A second copy
      // waits here until the first commits, then inserts nothing.
      const inserted = await tx.trigger.createMany({
        data: [{ key: input.key, source: input.source, payload: input.payload, receivedAt: at }],
        skipDuplicates: true,
      });
      if (inserted.count === 0) {
        const first = await tx.trigger.findUnique({ where: { key: input.key }, include: { student: true } });
        // A double click shows the second reply, so it must carry the flag too.
        return { outcome: "duplicate", studentId: first?.studentId ?? null, flagged: first?.student?.needsAttention ?? false };
      }

      const actor = input.source === "TRIAL" ? "admin" : "system";
      const event = { type: "trigger.received", actor, createdAt: at };

      // 1. Link, only through an explicit reference.
      let linkedId: string | null = null;
      if (input.studentRef) {
        linkedId = (await tx.student.findUnique({ where: { id: input.studentRef } }))?.id ?? null;
      }
      if (!linkedId && input.trialRef) {
        linkedId = (await tx.trigger.findUnique({ where: { key: `trial:${input.trialRef}` } }))?.studentId ?? null;
      }
      if (linkedId) {
        await tx.trigger.update({ where: { key: input.key }, data: { studentId: linkedId } });
        await tx.studentEvent.create({ data: { ...event, studentId: linkedId, data: { key: input.key, linked: true } } });
        return { outcome: "linked", studentId: linkedId, flagged: false };
      }

      // 2. Otherwise a new student. The same parent phone may be a sibling or the same
      // child twice, so we never merge: we create and ask a human to look.
      // Without this lock two triggers for one phone at once would not see each other.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.parentPhone}))`;
      const samePhone = await tx.student.findMany({
        where: { parentPhone: input.parentPhone },
        select: { id: true },
        orderBy: { createdAt: "asc" },
      });

      const reasons: string[] = [];
      if (samePhone.length > 0) {
        reasons.push(`Possible duplicate: same parent phone as student ${samePhone.map((s) => s.id).join(", ")}`);
      }
      if (input.studentRef || input.trialRef) {
        reasons.push(`Payment referred to an unknown trial or student: ${input.studentRef ?? input.trialRef}`);
      }
      const flagged = reasons.length > 0;

      // The staff member with the fewest students looks after this one.
      const cro = await tx.cro.findFirst({ orderBy: { students: { _count: "asc" } } });

      const student = await tx.student.create({
        data: {
          croId: cro?.id,
          parentPhone: input.parentPhone,
          parentName: input.parentName,
          parentEmail: input.parentEmail,
          needsAttention: flagged,
          attentionReason: flagged ? reasons.join(". ") : null,
          stageEnteredAt: at,
          createdAt: at,
        },
      });
      await tx.trigger.update({ where: { key: input.key }, data: { studentId: student.id } });
      await tx.studentEvent.create({
        data: { ...event, studentId: student.id, toStage: student.stage, data: { key: input.key, flags: reasons } },
      });
      await queueStageStart(tx, student.id, student.stage, at); // same transaction: no student without a form link
      return { outcome: "created", studentId: student.id, flagged };
    },
    { maxWait: 10_000, timeout: 20_000 }, // several round trips to a remote database
  );
}
