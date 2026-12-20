import { prisma } from "../lib/db";

export const ist = (time: string, day = "07") => new Date(`2030-01-${day}T${time}:00+05:30`);
export const later = (date: Date, minutes: number) => new Date(date.getTime() + minutes * 60_000);

/** Deletes everything belonging to these test students, and nothing else. */
export async function cleanUp(ids: string[]) {
  const where = { studentId: { in: ids } };
  const messages = await prisma.notification.findMany({ where, select: { id: true } });
  await prisma.mockProviderDelivery.deleteMany({ where: { notificationId: { in: messages.map((m) => m.id) } } });
  await prisma.deliveryAttempt.deleteMany({ where: { notification: where } });
  await prisma.notification.deleteMany({ where });
  await prisma.job.deleteMany({ where });
  await prisma.formToken.deleteMany({ where });
  await prisma.trigger.deleteMany({ where });
  await prisma.studentEvent.deleteMany({ where });
  await prisma.student.deleteMany({ where: { id: { in: ids } } });
  await prisma.$disconnect();
}
