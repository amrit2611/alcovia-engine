// Next.js calls register() once when the server starts. That is where the worker
// begins. No outside queue: the database is the queue.

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startWorker } = await import("./lib/start-worker");
    startWorker();
  }
}
