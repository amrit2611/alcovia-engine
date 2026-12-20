// The outbox: a message is saved as a row first and sent later by the worker.
// Call this inside a transaction, so "we decided to send" is saved together with
// whatever caused it.

import type { Prisma, RecipientRole, Stage } from "@/generated/prisma/client";
import { type QuietHoursConfig, nextAllowedSend } from "./quiet-hours";

export type NewMessage = {
  studentId: string;
  recipient: RecipientRole;
  templateKey: string;
  variables?: Record<string, string>;
  /** Only send while the student is still in this stage. */
  stage?: Stage;
  /** Same key twice = still one message. */
  dedupeKey: string;
};

/** One row for the phone (WhatsApp, later SMS) and one for email, if we have the address. */
export async function queueMessage(tx: Prisma.TransactionClient, message: NewMessage, at: Date, config: QuietHoursConfig) {
  const student = await tx.student.findUniqueOrThrow({ where: { id: message.studentId }, include: { cro: true } });
  const to = {
    PARENT: { name: student.parentName, phone: student.parentPhone, email: student.parentEmail },
    STUDENT: { name: student.studentName, phone: student.studentPhone, email: student.studentEmail },
    CRO: { name: student.cro?.name, phone: student.cro?.phone, email: student.cro?.email },
  }[message.recipient];
  if (!to.phone && !to.email) throw new Error(`no phone or email for ${message.recipient} of student ${student.id}`);

  const lanes = [
    ...(to.phone ? [{ lane: "PHONE" as const, channel: "WHATSAPP" as const, toAddress: to.phone }] : []),
    ...(to.email ? [{ lane: "EMAIL" as const, channel: "EMAIL" as const, toAddress: to.email }] : []),
  ];
  await tx.notification.createMany({
    data: lanes.map((lane) => ({
      ...lane,
      dedupeKey: `${message.dedupeKey}:${lane.lane}`,
      studentId: student.id,
      recipient: message.recipient,
      templateKey: message.templateKey,
      stage: message.stage,
      variables: { name: to.name ?? "there", ...message.variables },
      nextAttemptAt: nextAllowedSend(at, config),
      createdAt: at,
    })),
    skipDuplicates: true,
  });
}
