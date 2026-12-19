// Sends one signed payment twice at the same moment, then once with a wrong signature.
// npm run fire -- [phone] [trial reference]
import { createHmac, randomUUID } from "node:crypto";

const [phone = "+919812345678", trialRef] = process.argv.slice(2);
const url = `${process.env.APP_URL ?? "http://localhost:3000"}/api/webhooks/razorpay`;

const body = JSON.stringify({
  event: "payment.captured",
  payload: {
    payment: {
      entity: {
        id: `pay_${randomUUID().slice(0, 14)}`,
        contact: phone,
        email: "parent@example.com",
        notes: trialRef ? { trial_request_id: trialRef } : {},
      },
    },
  },
});
const good = createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET ?? "").update(body).digest("hex");

async function send(label, signature) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-razorpay-signature": signature },
    body,
  });
  console.log(label, res.status, await res.text());
}

await Promise.all([send("copy 1:", good), send("copy 2:", good)]);
await send("forged:", "0".repeat(64));
