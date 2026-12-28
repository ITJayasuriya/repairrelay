import { afterEach, beforeEach, expect, test, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  activate: vi.fn(),
  transport: vi.fn(),
  readActive: vi.fn(),
  retain: vi.fn(),
}));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));
vi.mock("../local/team-cache", () => ({
  activateTeamAccount: mocks.activate,
  readActiveTeamAccount: mocks.readActive,
  retainTeamAccount: mocks.retain,
}));
vi.mock("./team-transport", async (original) => ({
  ...(await original<typeof import("./team-transport")>()),
  createTeamTransport: mocks.transport,
}));
import { createTeamAuth } from "./team-auth";
const account = "10000000-0000-4000-8000-000000000001";
const cached = { user: { id: account }, access_token: "first" };
const config = { url: "https://example.supabase.co", publishableKey: "public" };
let notify: (event: string, session: typeof cached | null) => void;
const auth = {
  onAuthStateChange: vi.fn((callback) => {
    notify = callback;
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  }),
  getSession: vi.fn(),
  signInWithOAuth: vi.fn(),
  exchangeCodeForSession: vi.fn(),
  signOut: vi.fn(),
  stopAutoRefresh: vi.fn(),
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.createClient.mockReturnValue({ auth });
  mocks.activate.mockImplementation(async (accountId) =>
    accountId ? { accountId, generation: "generation" } : null,
  );
  mocks.transport.mockResolvedValue({ accountId: account });
  mocks.readActive.mockResolvedValue({
    accountId: account,
    generation: "generation",
  });
  mocks.retain.mockResolvedValue(undefined);
  auth.getSession.mockResolvedValue({ data: { session: cached }, error: null });
  auth.signOut.mockResolvedValue({ error: null });
  auth.exchangeCodeForSession.mockResolvedValue({ error: null });
  vi.stubGlobal("location", { origin: "https://repair.example" });
  vi.stubGlobal("history", { replaceState: vi.fn() });
  vi.stubGlobal("localStorage", {
    getItem: vi.fn(() => JSON.stringify(cached)),
  });
});
afterEach(() => vi.unstubAllGlobals());

test("PKCE owns token persistence and uses bounded uncached cookieless requests", async () => {
  const owner = createTeamAuth(config);
  const options = mocks.createClient.mock.calls[0]![2];
  expect(options.auth).toMatchObject({
    flowType: "pkce",
    detectSessionInUrl: false,
    persistSession: true,
    storageKey: "repairrelay-auth:example.supabase.co",
  });
  const fetcher = vi.fn().mockResolvedValue(Response.json({}));
  vi.stubGlobal("fetch", fetcher);
  await options.global.fetch("https://example.supabase.co/auth/v1/user", {});
  expect(fetcher.mock.calls[0]![1]).toMatchObject({
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
  });
  expect(fetcher.mock.calls[0]![1].signal).toBeInstanceOf(AbortSignal);
  auth.signInWithOAuth.mockResolvedValue({
    data: { url: "https://provider.example" },
  });
  expect(await owner.beginGoogleLogin()).toBe("https://provider.example");
  expect(auth.signInWithOAuth).toHaveBeenCalledWith({
    provider: "google",
    options: {
      redirectTo: "https://repair.example/auth/callback",
      skipBrowserRedirect: true,
    },
  });
  owner.dispose();
});

test.each(["?code=secret", "?code=secret&sb_flow_id=flow"])(
  "callback scrubs URL before exchanging %s",
  async (query) => {
    vi.stubGlobal("location", {
      href: `https://repair.example/auth/callback${query}#private`,
    });
    const owner = createTeamAuth(config);
    auth.exchangeCodeForSession.mockImplementationOnce(async (code) => {
      expect(code).toBe("secret");
      expect(history.replaceState).toHaveBeenCalledWith(
        null,
        "",
        "/auth/callback",
      );
      return { error: null };
    });
    await owner.completeCallback();
    owner.dispose();
  },
);

test.each([
  "?error=access_denied&error_description=private",
  "?code=a&code=b",
  "",
  "#access_token=private",
])("invalid callback %s never reaches token exchange", async (query) => {
  vi.stubGlobal("location", {
    href: `https://repair.example/auth/callback${query}`,
  });
  const owner = createTeamAuth(config);
  await expect(owner.completeCallback()).rejects.toMatchObject({
    reason: "authentication",
  });
  expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
  expect(history.replaceState).toHaveBeenCalledWith(null, "", "/auth/callback");
  owner.dispose();
});

test("verification failure cannot activate a cached identity; retry after refresh captures new token", async () => {
  const owner = createTeamAuth(config);
  mocks.transport.mockRejectedValueOnce(new Error("offline"));
  await expect(owner.connect()).rejects.toThrow("offline");
  expect(mocks.activate).not.toHaveBeenCalled();
  auth.getSession.mockResolvedValueOnce({
    data: { session: { ...cached, access_token: "refreshed" } },
  });
  await owner.connect();
  expect(mocks.transport).toHaveBeenLastCalledWith(
    config,
    account,
    "refreshed",
  );
  expect(mocks.activate).toHaveBeenLastCalledWith(account);
  owner.dispose();
});

test("identity changes during verification reject the connection before cache activation", async () => {
  const owner = createTeamAuth(config);
  mocks.transport.mockImplementationOnce(async () => {
    notify("SIGNED_OUT", null);
    return { accountId: account };
  });
  await expect(owner.connect()).rejects.toMatchObject({
    reason: "authentication",
  });
  expect(mocks.activate).not.toHaveBeenCalledWith(account);
  owner.dispose();
});

test("logout invalidates authority before revocation even if offline; no cache deletion", async () => {
  const owner = createTeamAuth(config);
  auth.signOut.mockImplementationOnce(async () => {
    expect(mocks.activate).toHaveBeenLastCalledWith(null);
    return { error: new Error("secret") };
  });
  await expect(owner.signOut()).rejects.toMatchObject({
    reason: "authentication",
  });
  owner.dispose();
  await expect(owner.connect()).rejects.toMatchObject({
    reason: "authentication",
  });
});

test("a switch during cache commit clears authority after the stale activation", async () => {
  const owner = createTeamAuth(config);
  notify("SIGNED_IN", cached);
  const writes: (string | null)[] = [];
  mocks.activate.mockImplementation(async (accountId) => {
    if (accountId === account) {
      notify("SIGNED_OUT", null);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    writes.push(accountId);
    return accountId ? { accountId, generation: "generation" } : null;
  });
  await expect(owner.connect()).rejects.toMatchObject({
    reason: "authentication",
  });
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(writes).toEqual([account, null]);
  owner.dispose();
});

test("anonymous initial credentials cannot authenticate, but do not erase explicit device recovery", async () => {
  const owner = createTeamAuth(config);
  auth.getSession.mockResolvedValueOnce({ data: { session: null } });
  notify("INITIAL_SESSION", null);
  await expect(owner.connect()).rejects.toMatchObject({
    reason: "authentication",
  });
  expect(mocks.activate).not.toHaveBeenCalled();
  expect(await owner.openSavedWork()).toMatchObject({ accountId: account });
  owner.dispose();
});

test("saved work uses the existing device fence without creating a transport or activating an identity", async () => {
  const owner = createTeamAuth(config);
  notify("INITIAL_SESSION", cached);
  expect(await owner.openSavedWork()).toMatchObject({ accountId: account });
  expect(mocks.retain).toHaveBeenCalledWith(account);
  expect(mocks.transport).not.toHaveBeenCalled();
  expect(mocks.activate).not.toHaveBeenCalled();
  mocks.readActive.mockResolvedValueOnce(null);
  await expect(owner.openSavedWork()).rejects.toMatchObject({
    reason: "authentication",
  });
  owner.dispose();
});

test("saved device work cannot reopen as a different SDK account or after a mid-read signout", async () => {
  const owner = createTeamAuth(config);
  vi.mocked(localStorage.getItem).mockReturnValueOnce(
    JSON.stringify({ user: { id: "20000000-0000-4000-8000-000000000002" } }),
  );
  await expect(owner.openSavedWork()).rejects.toMatchObject({
    reason: "authentication",
  });
  mocks.readActive.mockImplementationOnce(async () => {
    notify("SIGNED_OUT", null);
    return { accountId: account, generation: "generation" };
  });
  await expect(owner.openSavedWork()).rejects.toMatchObject({
    reason: "authentication",
  });
  expect(mocks.transport).not.toHaveBeenCalled();
  owner.dispose();
});

test("same-account refresh does not invalidate an online verification or wait on local entry", async () => {
  const owner = createTeamAuth(config);
  notify("INITIAL_SESSION", cached);
  mocks.transport.mockImplementationOnce(async () => {
    notify("TOKEN_REFRESHED", { ...cached, access_token: "rotated" });
    return { accountId: account };
  });
  await expect(owner.connect()).resolves.toMatchObject({
    session: { accountId: account },
  });
  auth.getSession.mockClear();
  await owner.openSavedWork();
  expect(auth.getSession).not.toHaveBeenCalled();
  owner.dispose();
});

test("a changed SDK identity during device read and denied SDK storage both fail closed", async () => {
  const owner = createTeamAuth(config);
  vi.mocked(localStorage.getItem)
    .mockReturnValueOnce(JSON.stringify(cached))
    .mockReturnValueOnce(
      JSON.stringify({ user: { id: "20000000-0000-4000-8000-000000000002" } }),
    );
  await expect(owner.openSavedWork()).rejects.toMatchObject({
    reason: "authentication",
  });
  vi.mocked(localStorage.getItem).mockImplementationOnce(() => {
    throw new Error("Storage blocked");
  });
  await expect(owner.openSavedWork()).rejects.toThrow("Storage blocked");
  expect(mocks.transport).not.toHaveBeenCalled();
  owner.dispose();
});

test("offline revocation failure reports local signout only after the SDK confirms credential removal", async () => {
  const owner = createTeamAuth(config);
  auth.signOut.mockImplementationOnce(async () => {
    expect(mocks.activate).toHaveBeenLastCalledWith(null);
    auth.getSession.mockResolvedValueOnce({
      data: { session: null },
      error: null,
    });
    notify("SIGNED_OUT", null);
    return { error: new Error("Offline revocation") };
  });
  expect(await owner.signOut()).toEqual({ revocationPending: true });
  expect(mocks.activate).toHaveBeenLastCalledWith(null);
  owner.dispose();
});
