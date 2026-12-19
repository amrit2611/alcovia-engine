import { handleTrigger, normalisePhone } from "@/lib/triggers";

// No login: admin auth is out of scope for this take-home.
export async function POST(request: Request) {
  const form = await request.formData();
  const field = (name: string) => String(form.get(name) ?? "").trim();

  const requestId = field("requestId");
  const parentPhone = normalisePhone(field("parentPhone"));
  if (!requestId || !parentPhone) {
    return Response.json({ error: "requestId and a 10 digit parent phone are required" }, { status: 400 });
  }

  const result = await handleTrigger({
    key: `trial:${requestId}`,
    source: "TRIAL",
    payload: { requestId, parentPhone },
    parentPhone,
    parentName: field("parentName") || undefined,
    parentEmail: field("parentEmail").toLowerCase() || undefined,
  });

  // 303: reloading the result page does not post the form again.
  const back = new URL("/admin/trial", request.url);
  back.searchParams.set("done", requestId);
  back.searchParams.set("flagged", String(result.flagged));
  return Response.redirect(back, 303);
}
