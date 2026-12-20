// Stands in for the student app. The app link in our messages opens this page.
import { notFound } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { firstLogin } from "@/lib/stages";

export default async function StudentAppPage({ params }: PageProps<"/app/[studentId]">) {
  const { studentId } = await params;
  const student = await prisma.student.findUnique({ where: { id: studentId } });
  if (!student) notFound();

  async function login() {
    "use server";
    await firstLogin(studentId);
    revalidatePath(`/app/${studentId}`);
  }

  return (
    <main className="mx-auto max-w-md p-8">
      <h1 className="text-2xl font-semibold">Alcovia app (mock)</h1>
      {student.stage === "ACTIVE" && <p className="mt-3">Hi {student.studentName}, you are logged in.</p>}
      {student.stage === "FORM_PENDING" && <p className="mt-3">Your parent needs to fill in the form first.</p>}
      {student.stage === "APP_LOGIN_PENDING" && (
        <form action={login} className="mt-4">
          <button className="rounded border px-3 py-2">Log in as {student.studentName}</button>
        </form>
      )}
    </main>
  );
}
