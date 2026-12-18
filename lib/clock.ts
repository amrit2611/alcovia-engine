// RULE 1: every "now" in the app comes from here, never from new Date().
// now = real time + an offset saved in the database, so the admin clock buttons
// (+1 h, +4 h, +1 day) move the whole app forward for the demo.

import { prisma } from "./db";

async function offsetMs(): Promise<number> {
  const row = await prisma.systemClock.findUnique({ where: { id: 1 } });
  return Number(row?.offsetMs ?? 0);
}

export async function now(): Promise<Date> {
  return new Date(Date.now() + (await offsetMs()));
}

/** Move the app's clock forward by `ms`. Returns the new "now". */
export async function advanceClock(ms: number): Promise<Date> {
  const row = await prisma.systemClock.upsert({
    where: { id: 1 },
    create: { id: 1, offsetMs: BigInt(ms) },
    update: { offsetMs: { increment: BigInt(ms) } },
  });
  return new Date(Date.now() + Number(row.offsetMs));
}

/** Jump the app's clock to an exact moment (e.g. 17:30 IST for the demo). */
export async function setClockTo(target: Date): Promise<Date> {
  const offset = BigInt(target.getTime() - Date.now());
  await prisma.systemClock.upsert({ where: { id: 1 }, create: { id: 1, offsetMs: offset }, update: { offsetMs: offset } });
  return target;
}

export async function resetClock(): Promise<void> {
  await prisma.systemClock.upsert({ where: { id: 1 }, create: { id: 1, offsetMs: BigInt(0) }, update: { offsetMs: BigInt(0) } });
}
