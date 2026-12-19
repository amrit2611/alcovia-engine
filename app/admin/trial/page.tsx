import { randomUUID } from "node:crypto";
import { connection } from "next/server";

export default async function GrantTrialPage({ searchParams }: PageProps<"/admin/trial">) {
  await connection(); // render per visit, so every form gets its own request id
  const { done, flagged } = await searchParams;
  const input = "rounded border px-3 py-2";

  return (
    <main className="mx-auto max-w-md p-8">
      <h1 className="text-2xl font-semibold">Grant a trial</h1>
      {done && (
        <p className="mt-3">
          Trial granted. Reference for the payment link: <code>{done}</code>
          {flagged === "true" && " (flagged: possible duplicate)"}
        </p>
      )}
      <form action="/api/admin/trials" method="post" className="mt-4 flex flex-col gap-3">
        {/* Made once per page load: a double click sends the same id twice. */}
        <input type="hidden" name="requestId" value={randomUUID()} />
        <input className={input} name="parentPhone" placeholder="Parent phone" required />
        <input className={input} name="parentName" placeholder="Parent name" />
        <input className={input} name="parentEmail" type="email" placeholder="Parent email" />
        <button className={input}>Grant trial</button>
      </form>
    </main>
  );
}
