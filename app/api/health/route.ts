import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Proves the app can reach the database and that the migration has run. */
export async function GET() {
  try {
    const students = await prisma.student.count();
    return Response.json({ ok: true, students });
  } catch (error) {
    console.error("health check failed", error);
    return Response.json({ ok: false, error: "database not reachable or not migrated" }, { status: 503 });
  }
}
