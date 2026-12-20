import { checkFormLink } from "@/lib/form-links";

const MESSAGES = {
  used: "This link was already used. We have your form, so there is nothing more to do.",
  expired: "This link has expired. Please use the newest link we sent you, or call us.",
  invalid: "This link is not valid. Please check that you copied all of it.",
};

export default async function OnboardPage({ params, searchParams }: PageProps<"/onboard/[token]">) {
  const { token } = await params;
  const { done, error } = await searchParams;
  const state = await checkFormLink(token);
  const input = "rounded border px-3 py-2";

  return (
    <main className="mx-auto max-w-md p-8">
      <h1 className="text-2xl font-semibold">Welcome to Alcovia</h1>
      {state !== "open" ? (
        <p className="mt-3">{done && state === "used" ? "Thank you. We will send the app link next." : MESSAGES[state]}</p>
      ) : (
        <form action={`/api/onboard/${token}`} method="post" className="mt-4 flex flex-col gap-3">
          {error && <p role="alert">Please enter the student&apos;s name, a valid phone number and the class.</p>}
          <label className="flex flex-col gap-1">Student&apos;s name<input className={input} name="studentName" required /></label>
          <label className="flex flex-col gap-1">Student&apos;s phone<input className={input} name="studentPhone" type="tel" required /></label>
          <label className="flex flex-col gap-1">Student&apos;s email (optional)<input className={input} name="studentEmail" type="email" /></label>
          <label className="flex flex-col gap-1">Class<input className={input} name="grade" required /></label>
          <button className={input}>Submit</button>
        </form>
      )}
    </main>
  );
}
