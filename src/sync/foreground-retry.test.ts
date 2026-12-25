import { afterEach, expect, it, vi } from "vitest";
import { createForegroundRetry } from "./foreground-retry";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("backs off with bounded jitter, deduplicates hints and resets after success", async () => {
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  const pass = vi.fn().mockResolvedValue("retry");
  const retry = createForegroundRetry(pass, () => true);
  await retry.request();
  for (const delay of [1500, 3000, 6000, 12000, 24000, 45000, 45000]) {
    retry.hint();
    const count = pass.mock.calls.length;
    await vi.advanceTimersByTimeAsync(delay - 1);
    expect(pass).toHaveBeenCalledTimes(count);
    await vi.advanceTimersByTimeAsync(1);
    expect(pass).toHaveBeenCalledTimes(count + 1);
  }
  pass.mockResolvedValueOnce("complete");
  await retry.request();
  expect(vi.getTimerCount()).toBe(0);
  await retry.request();
  const count = pass.mock.calls.length;
  await vi.advanceTimersByTimeAsync(1500);
  expect(pass).toHaveBeenCalledTimes(count + 1);
  retry.stop();
});

it("waits while hidden/offline and resumes on a foreground hint", async () => {
  vi.useFakeTimers();
  let active = false;
  const pass = vi.fn().mockResolvedValue("retry");
  const retry = createForegroundRetry(pass, () => active);
  await retry.request();
  await vi.runOnlyPendingTimersAsync();
  retry.hint();
  expect(pass).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
  active = true;
  retry.hint();
  await vi.advanceTimersByTimeAsync(0);
  expect(pass).toHaveBeenCalledTimes(2);
  retry.stop();
});

it("never repeats a claim action and stops in-flight work from scheduling after disposal", async () => {
  vi.useFakeTimers();
  const pass = vi.fn().mockResolvedValue("complete");
  const retry = createForegroundRetry(pass, () => true);
  const claim = vi.fn().mockResolvedValue("retry");
  await retry.request(claim);
  await vi.runOnlyPendingTimersAsync();
  expect(claim).toHaveBeenCalledTimes(1);
  expect(pass).toHaveBeenCalledTimes(1);
  let finish!: (retry: "retry") => void;
  const pending = retry.request(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await retry.request();
  retry.stop();
  finish("retry");
  await pending;
  expect(vi.getTimerCount()).toBe(0);
  await retry.request();
  expect(pass).toHaveBeenCalledTimes(1);
});

it("pauses terminal errors until an explicit manual request", async () => {
  vi.useFakeTimers();
  const pass = vi.fn().mockResolvedValue("paused");
  const retry = createForegroundRetry(pass, () => true);
  await retry.request();
  retry.hint();
  await vi.advanceTimersByTimeAsync(120000);
  expect(pass).toHaveBeenCalledTimes(1);
  await retry.request();
  expect(pass).toHaveBeenCalledTimes(2);
  retry.stop();
});
