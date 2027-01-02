import { expect, test, vi, afterEach } from "vitest";
import { requireTeamProtocol, requireTeamVersion } from "./team-protocol";
import { createTeamTransport } from "./team-transport";
const config = { url: "https://example.supabase.co", publishableKey: "public" };
const accountId = "10000000-0000-4000-8000-000000000001";
afterEach(() => vi.unstubAllGlobals());

test("negotiates compatible command and snapshot versions with overlapping upgrade support", () => {
  for (const input of [
    { command_versions: [1], snapshot_versions: [1] },
    { command_versions: [1, 2], snapshot_versions: [1, 2] },
  ])
    expect(() => requireTeamProtocol(input)).not.toThrow();
  for (const input of [
    { command_versions: [2], snapshot_versions: [1] },
    { command_versions: [1], snapshot_versions: [2] },
  ])
    expect(() => requireTeamProtocol(input)).toThrow("incompatible versions");
  for (const input of [
    null,
    {},
    { command_versions: ["1"], snapshot_versions: [1] },
    { command_versions: [], snapshot_versions: [1] },
  ])
    expect(() => requireTeamProtocol(input)).toThrow("Team request: rejected");
  expect(() => requireTeamVersion(2)).toThrow("incompatible versions");
  expect(() => requireTeamVersion(1)).not.toThrow();
});

test.each(["incompatible", "missing", "paused", "malformed"])(
  "%s protocol stops before any event access or mutation, using bounded safe errors",
  async (mode) => {
    const response =
      mode === "incompatible"
        ? Response.json({ command_versions: [2], snapshot_versions: [1] })
        : mode === "missing"
          ? Response.json({ message: "private" }, { status: 404 })
          : mode === "paused"
            ? Response.json({ message: "private" }, { status: 503 })
            : Response.json({ private: "payload" });
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ id: accountId }))
      .mockResolvedValueOnce(response);
    vi.stubGlobal("fetch", fetcher);
    await expect(
      createTeamTransport(config, accountId, "private-token"),
    ).rejects.toMatchObject({
      reason:
        mode === "paused"
          ? "unavailable"
          : mode === "malformed"
            ? "rejected"
            : "update_required",
    });
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      `${config.url}/auth/v1/user`,
      `${config.url}/rest/v1/rpc/read_repair_protocol`,
    ]);
    expect(fetcher.mock.calls[1]![1]).toMatchObject({
      method: "POST",
      body: "{}",
      cache: "no-store",
      credentials: "omit",
    });
  },
);
