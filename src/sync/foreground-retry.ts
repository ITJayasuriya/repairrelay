export type SyncResult = "complete" | "retry" | "paused";

// Only transient transport failures are retried. Durable command
// identities, permissions and cross-tab exclusion stay in the sync/storage layers.
export function createForegroundRetry(
  pass: () => Promise<SyncResult>,
  active: () => boolean,
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  let running = false;
  let stopped = false;
  let paused = false;
  const clear = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  async function request(operation = pass) {
    if (stopped || running) return;
    clear();
    paused = false;
    running = true;
    try {
      const result = await operation();
      if (stopped) return;
      if (result !== "retry") {
        paused = result === "paused";
        failures = 0;
        return;
      }
      // Equal jitter: grow from 1–2s to 30–60s, without a zero-delay loop.
      const ceiling = Math.min(60000, 2000 * 2 ** Math.min(failures++, 5));
      timer = setTimeout(
        () => {
          timer = undefined;
          if (active()) void request();
        },
        ceiling * (0.5 + Math.random() / 2),
      );
    } finally {
      running = false;
    }
  }
  return {
    request,
    hint() {
      if (!timer && !paused && active()) void request();
    },
    stop() {
      stopped = true;
      clear();
    },
  };
}
