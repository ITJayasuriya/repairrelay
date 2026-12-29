import { afterEach, expect, test, vi } from "vitest";
import { createTeamTransport } from "./team-transport";
const account = "10000000-0000-4000-8000-000000000001";
const other = "20000000-0000-4000-8000-000000000002";
const config = {
  url: "https://example.supabase.co",
  publishableKey: "public-test-key",
};
afterEach(() => vi.unstubAllGlobals());

test("verifies remote identity before dispatch and captures fixed credentials and endpoint", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ id: account }))
    .mockResolvedValueOnce(
      Response.json({ command_versions: [1], snapshot_versions: [1] }),
    )
    .mockImplementation(async () => Response.json({ cursor: 0, changes: [] }));
  vi.stubGlobal("fetch", fetcher);
  const source = { ...config };
  const transport = await createTeamTransport(source, account, "first-token");
  source.url = "https://untrusted.example";
  source.publishableKey = "other-key";
  await transport.pull(other, 4);
  await transport.bootstrap(other);
  expect(Object.isFrozen(transport)).toBe(true);
  expect(fetcher.mock.calls.map((c) => c[0])).toEqual([
    `${config.url}/auth/v1/user`,
    `${config.url}/rest/v1/rpc/read_repair_protocol`,
    `${config.url}/rest/v1/rpc/pull_repair_changes`,
    `${config.url}/rest/v1/rpc/bootstrap_repair_event`,
  ]);
  for (const [, options] of fetcher.mock.calls) {
    expect(options.headers.Authorization).toBe("Bearer first-token");
    expect(options.headers.apikey).toBe(config.publishableKey);
    expect(options.cache).toBe("no-store");
    expect(options.redirect).toBe("error");
    expect(options.credentials).toBe("omit");
    expect(options.signal).toBeInstanceOf(AbortSignal);
  }
  expect(JSON.parse(fetcher.mock.calls[2]![1].body)).toEqual({
    p_event_id: other,
    p_after: 4,
    p_limit: 100,
  });
});

test("wrong remote account never yields a transport; insecure endpoints never receive tokens", async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({ id: other }));
  vi.stubGlobal("fetch", fetcher);
  await expect(
    createTeamTransport(config, account, "secret"),
  ).rejects.toMatchObject({ reason: "authentication" });
  for (const url of [
    "http://example.com",
    "https://user:pass@example.com",
    "https://example.com/path",
    "https://example.com/?x=1",
    "https://example.com/#token",
  ]) {
    await expect(
      createTeamTransport({ ...config, url }, account, "secret"),
    ).rejects.toThrow("Invalid team connection");
  }
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test.each([
  [401, "authentication"],
  [403, "permission"],
  [429, "unavailable"],
  [503, "unavailable"],
  [400, "rejected"],
])("HTTP %i is bounded safe %s failure", async (status, reason) => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ id: account }))
    .mockResolvedValueOnce(
      Response.json({ command_versions: [1], snapshot_versions: [1] }),
    )
    .mockResolvedValue(
      new Response("private repair data", { status: Number(status) }),
    );
  vi.stubGlobal("fetch", fetcher);
  const transport = await createTeamTransport(config, account, "secret");
  await expect(transport.pull(other, 0)).rejects.toMatchObject({ reason });
  expect(fetcher).toHaveBeenCalledTimes(3);
});

test("a hung request aborts without automatic retry or credential diagnostics", async () => {
  vi.useFakeTimers();
  const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms);
    return controller.signal;
  });
  const fetcher = vi.fn().mockImplementation(
    async (_url, options) =>
      new Promise((_, reject) => {
        options.signal.addEventListener("abort", () =>
          reject(new Error("secret")),
        );
      }),
  );
  vi.stubGlobal("fetch", fetcher);
  try {
    const result = expect(
      createTeamTransport(config, account, "secret"),
    ).rejects.toMatchObject({
      reason: "unavailable",
      message: "Team request: unavailable. Pending work is retained.",
    });
    await vi.advanceTimersByTimeAsync(15000);
    await result;
    expect(fetcher).toHaveBeenCalledTimes(1);
  } finally {
    timeout.mockRestore();
    vi.useRealTimers();
  }
});

test("Auth rejects a deleted user without treating it as event permission failure", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(new Response("private Auth error", { status: 403 })),
  );
  await expect(
    createTeamTransport(config, account, "secret"),
  ).rejects.toMatchObject({ reason: "authentication" });
});

test("PostgREST closed-event rejection pauses mutation retries while unrelated server faults remain unavailable", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ id: account }))
    .mockResolvedValueOnce(
      Response.json({ command_versions: [1], snapshot_versions: [1] }),
    )
    .mockImplementation(async () =>
      Response.json({ code: "55000" }, { status: 500 }),
    );
  vi.stubGlobal("fetch", fetcher);
  const transport = await createTeamTransport(config, account, "test-token");
  const input = {
    p_schema_version: 1 as const,
    p_event_id: other,
    p_command_id: account,
    p_case_id: account,
    p_base_version: 1,
    p_kind: "note" as const,
    p_payload: { body: "Synthetic late work" },
  };
  await expect(transport.apply(input)).rejects.toMatchObject({
    reason: "rejected",
  });
  await expect(
    transport.closeEvent({
      eventId: other,
      commandId: account,
      expectedChangeSeq: 1,
      expectedMembershipVersion: 0,
    }),
  ).rejects.toMatchObject({ reason: "rejected" });
  await expect(
    transport.setMember({
      eventId: other,
      userId: account,
      expectedVersion: 0,
      role: null,
    }),
  ).rejects.toMatchObject({ reason: "rejected" });
  await expect(transport.pull(other, 0)).rejects.toMatchObject({
    reason: "unavailable",
  });
  fetcher.mockResolvedValueOnce(
    Response.json({ code: "XX000" }, { status: 500 }),
  );
  await expect(transport.apply(input)).rejects.toMatchObject({
    reason: "unavailable",
  });
});
