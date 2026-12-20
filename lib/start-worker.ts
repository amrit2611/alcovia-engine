import { runTick } from "./worker";

const EVERY_MS = 10_000;
const globalForWorker = globalThis as unknown as { workerStarted?: boolean };

export function startWorker() {
  if (globalForWorker.workerStarted) return;
  globalForWorker.workerStarted = true;

  let busy = false;
  setInterval(async () => {
    if (busy) return; // the last tick is still running
    busy = true;
    try {
      await runTick();
    } catch (error) {
      console.error("worker tick failed", error);
    } finally {
      busy = false;
    }
  }, EVERY_MS);
}
