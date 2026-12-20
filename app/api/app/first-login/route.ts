import { firstLogin } from "@/lib/stages";

const STATUS = { logged_in: 200, already_active: 200, form_pending: 409, not_found: 404 };

// The student app would call this after its own login. That login is mocked here.
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (typeof body?.studentId !== "string") return Response.json({ error: "studentId is required" }, { status: 400 });
  const result = await firstLogin(body.studentId);
  return Response.json({ result }, { status: STATUS[result] });
}
