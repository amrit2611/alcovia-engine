import { isValidSignature } from "@/lib/razorpay";
import { handleTrigger, normalisePhone } from "@/lib/triggers";

export async function POST(request: Request) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) return Response.json({ error: "webhook secret not configured" }, { status: 500 });

  // Check the signature on the raw text, before parsing anything.
  const raw = await request.text();
  if (!isValidSignature(raw, request.headers.get("x-razorpay-signature"), secret)) {
    return Response.json({ error: "bad signature" }, { status: 401 });
  }

  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return Response.json({ error: "body is not JSON" }, { status: 400 });
  }
  // Other events get a 200 so Razorpay does not keep retrying them.
  if (body?.event !== "payment.captured") return Response.json({ ignored: true });

  const payment = body.payload?.payment?.entity;
  const parentPhone = normalisePhone(payment?.contact);
  if (typeof payment?.id !== "string" || !parentPhone) {
    console.error("payment without a usable id or phone", payment?.id);
    return Response.json({ error: "payment id and contact are required" }, { status: 422 });
  }

  // If this throws, the whole transaction rolls back and Razorpay retries.
  const result = await handleTrigger({
    key: `razorpay:${payment.id}`,
    source: "RAZORPAY",
    payload: body,
    parentPhone,
    parentName: payment.notes?.parent_name,
    parentEmail: payment.email?.trim().toLowerCase() || undefined,
    studentRef: payment.notes?.student_id,
    trialRef: payment.notes?.trial_request_id,
  });
  return Response.json(result);
}
