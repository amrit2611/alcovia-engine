// The pretend WhatsApp / SMS / email company. It behaves like a real one in the way
// that matters: a message id it has already delivered is ignored (RULE 5).
// Test phones: ending 0000 = WhatsApp fails. Ending 9999 = WhatsApp and SMS fail.

import type { Channel } from "@/generated/prisma/client";
import { prisma } from "./db";

export type OutgoingMessage = {
  notificationId: string;
  channel: Channel;
  toAddress: string;
  subject: string | null;
  body: string;
};

export async function deliver(message: OutgoingMessage, at: Date): Promise<void> {
  const { channel, toAddress } = message;
  if (channel !== "EMAIL" && toAddress.endsWith("9999")) throw new Error(`${channel} failed for ${toAddress}`);
  if (channel === "WHATSAPP" && toAddress.endsWith("0000")) throw new Error(`${channel} failed for ${toAddress}`);

  await prisma.mockProviderDelivery.createMany({ data: [{ ...message, deliveredAt: at }], skipDuplicates: true });
}
