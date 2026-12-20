import { submitForm } from "@/lib/form-links";
import { normalisePhone } from "@/lib/triggers";

export async function POST(request: Request, { params }: RouteContext<"/api/onboard/[token]">) {
  const { token } = await params;
  const form = await request.formData();
  const field = (name: string) => String(form.get(name) ?? "").trim();
  const back = new URL(`/onboard/${encodeURIComponent(token)}`, request.url);

  const studentName = field("studentName");
  const studentPhone = normalisePhone(field("studentPhone"));
  const grade = field("grade");
  if (!studentName || !studentPhone || !grade) {
    back.searchParams.set("error", "1");
    return Response.redirect(back, 303);
  }

  const result = await submitForm(token, {
    studentName,
    studentPhone,
    studentEmail: field("studentEmail").toLowerCase() || undefined,
    grade,
  });
  if (result === "open") back.searchParams.set("done", "1");
  return Response.redirect(back, 303); // the page explains a used or expired link
}
