import { verifyReceiptFeed } from "./test-receipt-feed.mjs";
import { verifyWorkspaceDeletion } from "./test-workspace-deletion.mjs";
import { measureEventEnvelope } from "./measure-event-envelope.mjs";
import { verifyOfflineWorkspace } from "./test-workspace-offline.mjs";
import { verifyRepairSummary } from "./test-repair-summary.mjs";
import { verifyWorkspaceClosure } from "./test-workspace-closure.mjs";
import assert from "node:assert/strict";
import { verifyEventDiscovery } from "./test-event-discovery.mjs";
import { verifyWorkspaceMembership } from "./test-workspace-membership.mjs";
import {
  verifyWorkspaceActions,
  verifyWorkspaceConflict,
  verifyWorkspaceReconnect,
} from "./test-workspace-actions.mjs";
import { createHmac, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createServer } from "vite";
import { chromium } from "@playwright/test";

// Fixed disposable local stack only. Credentials remain in memory, never output.
const docker = (args, input) =>
  execFileSync("docker", args, {
    input,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
  });
const sql = (input) =>
  docker(
    [
      "exec",
      "-i",
      "supabase_db_repairrelay",
      "psql",
      "-X",
      "-qAt",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
    ],
    input,
  ).trim();
const secret = docker([
  "exec",
  "supabase_auth_repairrelay",
  "printenv",
  "GOTRUE_JWT_SECRET",
]).trim();
const local = JSON.parse(
  execFileSync("npx", ["supabase", "status", "-o", "json"], {
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
  }),
);
assert.equal(local.API_URL, "http://127.0.0.1:54321");
const token = (actor, exp = Math.floor(Date.now() / 1000) + 600) => {
  const encode = (value) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const body = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: actor, role: "authenticated", aud: "authenticated", exp })}`;
  return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
};
const measureEnvelope = process.env.REPAIRRELAY_MEASURE_ENVELOPE === "1";
const actors = Array.from({ length: measureEnvelope ? 10 : 3 }, () =>
  randomUUID(),
);
const authPassword = randomUUID() + "Aa1!";
const event = randomUUID();
const discoveryEvent = randomUUID();
const closureEvent = randomUUID();
const offlineEvent = randomUUID();
const envelopeEvent = randomUUID();
const senderEvent = randomUUID();
const receiptEvent = randomUUID();
const caseId = randomUUID();
const createId = randomUUID();
// Fail before starting a server or creating fixtures if local prerequisites are missing.
assert.ok(local.ANON_KEY);
sql("select 1 from public.event_changes limit 0;");
const server = await createServer({
  server: { host: "127.0.0.1", port: 0, open: false },
});
await server.listen();
let browser;
try {
  // Auth-managed disposable users also support real /auth/v1/user verification.
  assert.ok(local.SERVICE_ROLE_KEY);
  for (const id of actors) {
    const response = await fetch(`${local.API_URL}/auth/v1/admin/users`, {
      method: "POST",
      headers: {
        apikey: local.SERVICE_ROLE_KEY,
        Authorization: `Bearer ${local.SERVICE_ROLE_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        id,
        email: `${id}@example.invalid`,
        email_confirm: true,
        password: authPassword,
      }),
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(response.ok, true, "Local Auth fixture creation failed");
    const user = await response.json();
    assert.equal(user.id, id);
  }
  browser = await chromium.launch();
  const contexts = await Promise.all(actors.map(() => browser.newContext()));
  const pages = await Promise.all(contexts.map((c) => c.newPage()));
  await Promise.all(
    pages.map((p) =>
      p.goto(`http://127.0.0.1:${server.httpServer.address().port}`),
    ),
  );
  const rpc = (index, name, args) =>
    pages[index].evaluate(
      async ({ url, key, access, name, args }) => {
        try {
          const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
            method: "POST",
            headers: {
              apikey: key,
              Authorization: `Bearer ${access}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(args),
            signal: AbortSignal.timeout(10000),
          });
          return { http: response.status, data: await response.json() };
        } catch {
          return { http: 0 };
        }
      },
      {
        url: local.API_URL,
        key: local.ANON_KEY,
        access: token(actors[index]),
        name,
        args,
      },
    );
  await verifyReceiptFeed(
    pages[0],
    local,
    actors[0],
    token(actors[0]),
    rpc,
    receiptEvent,
  );
  await verifyEventDiscovery(pages, local, actors, token, discoveryEvent);
  const applied = (result) => {
    assert.equal(result.http, 200);
    assert.equal(result.data.status, "applied");
    return result.data;
  };
  assert.equal(
    (
      await rpc(0, "create_event", {
        p_event_id: event,
        p_title: "Synthetic browser race",
        p_event_date: "2026-11-30",
        p_timezone: "UTC",
      })
    ).http,
    200,
  );
  for (let i = 1; i < 3; i++)
    assert.equal(
      (
        await rpc(0, "set_event_member", {
          p_event_id: event,
          p_user_id: actors[i],
          p_expected_version: i - 1,
          p_role: "repairer",
        })
      ).http,
      200,
    );
  const command = (kind, id, base, payload = {}) => ({
    p_event_id: event,
    p_command_id: id,
    p_case_id: caseId,
    p_base_version: base,
    p_kind: kind,
    p_payload: payload,
  });
  const intake = command("create", createId, 0, {
    category: "Lamp",
    fault: "Synthetic no light",
  });
  // Let the real server commit, then lose the response before it reaches the page.
  await pages[0].route(
    "**/rpc/apply_repair_command",
    async (route) => {
      await route.fetch();
      await route.abort("failed");
    },
    { times: 1 },
  );
  assert.equal((await rpc(0, "apply_repair_command", intake)).http, 0);
  const created = applied(await rpc(0, "apply_repair_command", intake));
  assert.equal(created.case.ticket_no, 1);
  assert.equal(
    sql(`select next_ticket_no from public.events where id='${event}'`),
    "2",
  );
  console.log(
    "PASS: browser lost intake response retries to one canonical ticket",
  );
  const claims = await Promise.all(
    [1, 2].map((i) =>
      rpc(i, "apply_repair_command", command("claim", randomUUID(), 1)),
    ),
  );
  assert.ok(claims.every((r) => r.http === 200));
  assert.deepEqual(claims.map((r) => r.data.status).sort(), [
    "applied",
    "conflict",
  ]);
  const winner = claims[0].data.status === "applied" ? 1 : 2;
  const owner = claims[winner - 1].data.case.assigned_to;
  assert.equal(owner, actors[winner]);
  assert.equal(
    claims.find((r) => r.data.status === "conflict").data.case.assigned_to,
    owner,
  );
  console.log("PASS: simultaneous browser claims confirm exactly one owner");
  const note = command("note", randomUUID(), 2, {
    body: "Synthetic offline diagnosis",
  });
  await contexts[winner].setOffline(true);
  assert.equal((await rpc(winner, "apply_repair_command", note)).http, 0);
  assert.equal(
    sql(`select count(*) from public.case_notes where event_id='${event}'`),
    "0",
  );
  await contexts[winner].setOffline(false);
  await pages[winner].route(
    "**/rpc/apply_repair_command",
    async (route) => {
      await route.fetch();
      await route.abort("failed");
    },
    { times: 1 },
  );
  assert.equal((await rpc(winner, "apply_repair_command", note)).http, 0);
  assert.equal(applied(await rpc(winner, "apply_repair_command", note)).seq, 3);
  assert.equal(
    sql(`select count(*) from public.case_notes where event_id='${event}'`),
    "1",
  );
  console.log(
    "PASS: browser offline/reconnect and lost note acknowledgment preserve one note",
  );
  const snapshot = await rpc(winner, "bootstrap_repair_event", {
    p_event_id: event,
  });
  assert.equal(snapshot.http, 200);
  assert.equal(snapshot.data.role, "repairer");
  assert.equal(snapshot.data.cursor, 3);
  assert.equal(snapshot.data.cases[0].assigned_to, owner);
  assert.equal(snapshot.data.notes.length, 1);
  console.log(
    "PASS: real REST bootstrap returns canonical cases, notes and cursor",
  );
  const ownerSnapshot = await rpc(0, "bootstrap_repair_event", {
    p_event_id: event,
  });
  assert.equal(ownerSnapshot.http, 200);
  await pages[0].evaluate(
    async ({ account, event, snapshot }) => {
      const { activateTeamAccount, cacheTeamBootstrap } =
        await import("/src/local/team-cache.ts");
      const session = await activateTeamAccount(account);
      await cacheTeamBootstrap(session, event, snapshot);
    },
    { account: actors[0], event, snapshot: ownerSnapshot.data },
  );
  const feed = await rpc(winner, "pull_repair_changes", {
    p_event_id: event,
    p_after: 0,
    p_limit: 2,
  });
  assert.equal(feed.data.cursor, 2);
  const tail = await rpc(winner, "pull_repair_changes", {
    p_event_id: event,
    p_after: feed.data.cursor,
  });
  assert.deepEqual(
    tail.data.changes.map((c) => c.seq),
    [3],
  );
  console.log(
    "PASS: real REST paginated feed includes committed claim and note",
  );
  // Two separate browser contexts compete at the same reviewed version.
  const edits = await Promise.all([
    rpc(
      winner,
      "apply_repair_command",
      command("status", randomUUID(), 3, {
        status: "waiting-for-part",
      }),
    ),
    rpc(
      0,
      "apply_repair_command",
      command("reassign", randomUUID(), 3, {
        assigned_to: actors[winner === 1 ? 2 : 1],
      }),
    ),
  ]);
  assert.equal(
    edits.filter((r) => r.http === 200 && r.data.status === "applied").length,
    1,
  );
  const rejectedEdit = edits.find((r) => r.data.status !== "applied");
  if (rejectedEdit.http === 403) {
    // Reassignment committed first: the former assignee has no mutation authority.
    assert.equal(rejectedEdit, edits[0]);
    assert.equal(rejectedEdit.data.message, "case_permission_denied");
    assert.equal(edits[1].data.case.assigned_to, actors[winner === 1 ? 2 : 1]);
  } else {
    assert.equal(rejectedEdit.http, 200);
    assert.equal(rejectedEdit.data.status, "conflict");
    assert.equal(rejectedEdit.data.case.version, 4);
  }
  assert.equal(
    sql(`select version from public.repair_cases where id='${caseId}'`),
    "4",
  );
  console.log(
    "PASS: competing browser status/reassignment preserves one edit and rejects stale or unauthorized intent",
  );
  const reassignment = command("reassign", randomUUID(), 4, {
    assigned_to: actors[0],
  });
  await pages[0].route(
    "**/rpc/apply_repair_command",
    async (route) => {
      await route.fetch();
      await route.abort("failed");
    },
    { times: 1 },
  );
  assert.equal((await rpc(0, "apply_repair_command", reassignment)).http, 0);
  assert.equal(
    applied(await rpc(0, "apply_repair_command", reassignment)).case.version,
    5,
  );
  const denied = await rpc(
    winner,
    "apply_repair_command",
    command("status", randomUUID(), 5, { status: "in-progress" }),
  );
  assert.equal(denied.http, 403);
  assert.equal(denied.data.message, "case_permission_denied");
  console.log(
    "PASS: lost reassignment response retries once; previous assignee loses write permission",
  );
  const closure = command("close", randomUUID(), 5, { outcome: "repairable" });
  await pages[0].route(
    "**/rpc/apply_repair_command",
    async (route) => {
      await route.fetch();
      await route.abort("failed");
    },
    { times: 1 },
  );
  assert.equal((await rpc(0, "apply_repair_command", closure)).http, 0);
  const closed = applied(await rpc(0, "apply_repair_command", closure));
  assert.equal(closed.case.status, "completed");
  assert.equal(closed.case.outcome, "repairable");
  assert.equal(closed.case.version, 6);
  const final = await rpc(0, "bootstrap_repair_event", { p_event_id: event });
  assert.equal(final.data.cursor, 6);
  assert.equal(final.data.cases[0].outcome, "repairable");
  const changes = await rpc(0, "pull_repair_changes", {
    p_event_id: event,
    p_after: 3,
  });
  assert.deepEqual(
    changes.data.changes.map((c) => c.seq),
    [4, 5, 6],
  );
  assert.equal(changes.data.changes.at(-1).data.case.outcome, "repairable");
  console.log(
    "PASS: lost outcome response retries once; bootstrap/feed retain explicit outcome",
  );
  const closeEvent = {
    p_event_id: event,
    p_command_id: randomUUID(),
    p_expected_change_seq: 6,
    p_expected_membership_version: 2,
  };
  await pages[0].route(
    "**/rpc/close_repair_event",
    async (route) => {
      await route.fetch();
      await route.abort("failed");
    },
    { times: 1 },
  );
  const closeRetries = await Promise.all([
    rpc(0, "close_repair_event", closeEvent),
    rpc(0, "close_repair_event", closeEvent),
  ]);
  assert.deepEqual(closeRetries.map((r) => r.http).sort(), [0, 200]);
  const eventClosed = applied(await rpc(0, "close_repair_event", closeEvent));
  assert.equal(eventClosed.seq, 7);
  assert.equal(eventClosed.event.status, "closed");
  const late = await rpc(
    0,
    "apply_repair_command",
    command("note", randomUUID(), 6, { body: "Late offline work" }),
  );
  assert.equal(late.data.message, "event_closed");
  const end = await rpc(0, "pull_repair_changes", {
    p_event_id: event,
    p_after: 6,
  });
  assert.equal(end.data.changes.length, 1);
  assert.equal(end.data.changes[0].kind, "event-close");
  assert.equal(end.data.changes[0].case_id, null);
  console.log(
    "PASS: concurrent close retries and lost response close once; late offline writes rejected",
  );
  const cached = await pages[0].evaluate(
    async ({ account, event, changes, closure }) => {
      const { activateTeamAccount, cacheTeamPage, readTeamEvent } =
        await import("/src/local/team-cache.ts");
      const session = await activateTeamAccount(account);
      await cacheTeamPage(session, event, 3, changes);
      await cacheTeamPage(session, event, 6, closure);
      return readTeamEvent(session, event);
    },
    { account: actors[0], event, changes: changes.data, closure: end.data },
  );
  assert.equal(cached.cursor, 7);
  assert.equal(cached.event.status, "closed");
  assert.equal(cached.cases[0].outcome, "repairable");
  assert.equal(cached.notes.length, 1);
  await pages[0].reload();
  const restored = await pages[0].evaluate(
    async ({ account, event }) => {
      const { activateTeamAccount, readTeamEvent } =
        await import("/src/local/team-cache.ts");
      return readTeamEvent(await activateTeamAccount(account), event);
    },
    { account: actors[0], event },
  );
  assert.deepEqual(restored, cached);
  console.log(
    "PASS: actual REST bootstrap and workflow/closure pages persist atomically through reload",
  );
  assert.equal(
    (
      await rpc(0, "create_event", {
        p_event_id: senderEvent,
        p_title: "Synthetic sender",
        p_event_date: "2026-12-05",
        p_timezone: "UTC",
      })
    ).http,
    200,
  );
  const senderBootstrap = await rpc(0, "bootstrap_repair_event", {
    p_event_id: senderEvent,
  });
  assert.equal(senderBootstrap.http, 200);
  const senderFixture = await pages[0].evaluate(
    async ({ account, event, snapshot }) => {
      const { activateTeamAccount, cacheTeamBootstrap } =
        await import("/src/local/team-cache.ts");
      const { queueTeamIntent } = await import("/src/local/team-outbox.ts");
      const session = await activateTeamAccount(account);
      await cacheTeamBootstrap(session, event, snapshot);
      const caseId = crypto.randomUUID();
      const create = {
        commandId: crypto.randomUUID(),
        caseId,
        kind: "create",
        payload: { category: "Electronics", fault: "Synthetic sender" },
      };
      await queueTeamIntent(session, event, create);
      for (const body of ["First offline context", "Second offline context"])
        await queueTeamIntent(session, event, {
          commandId: crypto.randomUUID(),
          caseId,
          kind: "note",
          payload: { body },
        });
      return { session, create };
    },
    { account: actors[0], event: senderEvent, snapshot: senderBootstrap.data },
  );
  const send = (access = token(actors[0])) =>
    pages[0].evaluate(
      async ({ session, event, url, key, access }) => {
        const { syncTeamEvent } = await import("/src/sync/team-sync.ts");
        const { readTeamWorkspace } = await import("/src/local/team-outbox.ts");
        const { createTeamTransport } =
          await import("/src/api/team-transport.ts");
        let failed = false;
        let reason;
        let pullRequests = 0;
        try {
          const transport = await createTeamTransport(
            { url, publishableKey: key },
            session.accountId,
            access,
          );
          await syncTeamEvent(session, event, {
            ...transport,
            pull: (...args) => {
              pullRequests++;
              return transport.pull(...args);
            },
          });
        } catch (error) {
          failed = true;
          reason = error.reason;
        }
        return {
          failed,
          reason,
          pullRequests,
          workspace: await readTeamWorkspace(session, event),
        };
      },
      {
        session: senderFixture.session,
        event: senderEvent,
        url: local.API_URL,
        key: local.ANON_KEY,
        access,
      },
    );
  const mismatch = await pages[0].evaluate(
    async ({ url, key, access, wrongAccount }) => {
      const { createTeamTransport } =
        await import("/src/api/team-transport.ts");
      try {
        await createTeamTransport(
          { url, publishableKey: key },
          wrongAccount,
          access,
        );
        return false;
      } catch (error) {
        return { reason: error.reason, message: error.message };
      }
    },
    {
      url: local.API_URL,
      key: local.ANON_KEY,
      access: token(actors[0]),
      wrongAccount: actors[1],
    },
  );
  assert.equal(mismatch.reason, "authentication", JSON.stringify(mismatch));
  await pages[0].evaluate(async () => {
    await import("/src/sync/team-sync.ts");
  });
  const expired = await send(
    token(actors[0], Math.floor(Date.now() / 1000) - 600),
  );
  assert.equal(expired.reason, "authentication");
  assert.equal(expired.workspace.pending.length, 3);
  await contexts[0].setOffline(true);
  const disconnected = await send();
  assert.equal(disconnected.failed, true);
  assert.equal(disconnected.workspace.pending.length, 3);
  await contexts[0].setOffline(false);
  console.log(
    "PASS: server-verified auth rejects account mismatch; offline foreground pass retains all work before reconnect",
  );
  await pages[0].route(
    "**/rpc/apply_repair_command",
    async (route) => {
      await route.fetch();
      await route.abort("failed");
    },
    { times: 1 },
  );
  const lostCreate = await send();
  assert.equal(lostCreate.failed, true);
  assert.equal(lostCreate.workspace.pending.length, 3);
  assert.equal(lostCreate.workspace.snapshot.cases.length, 0);
  await pages[0].reload();
  // Lose the first dependent note response after the retried create is acknowledged.
  let lostNote = false;
  await pages[0].route("**/rpc/apply_repair_command", async (route) => {
    if (!lostNote && route.request().postDataJSON().p_kind === "note") {
      lostNote = true;
      await route.fetch();
      await route.abort("failed");
    } else await route.continue();
  });
  const lost = await send();
  assert.equal(lost.failed, true);
  assert.equal(lost.workspace.pending.length, 2);
  assert.equal(lost.workspace.snapshot.cases.length, 1);
  await pages[0].unroute("**/rpc/apply_repair_command");
  await pages[0].reload();
  const done = await send();
  assert.equal(done.failed, false);
  assert.equal(
    done.pullRequests,
    1,
    "Contiguous receipts need only the final feed check",
  );
  assert.equal(done.workspace.pending.length, 0);
  assert.equal(done.workspace.snapshot.notes.length, 2);
  assert.equal(done.workspace.snapshot.cursor, 3);
  assert.equal(
    sql(
      `select count(*) from public.applied_commands where event_id='${senderEvent}'`,
    ),
    "3",
  );
  assert.equal(
    sql(`select next_ticket_no from public.events where id='${senderEvent}'`),
    "2",
  );
  const verifiedSnapshot = await pages[0].evaluate(
    async ({ url, key, access, account, event }) => {
      const { createTeamTransport } =
        await import("/src/api/team-transport.ts");
      const transport = await createTeamTransport(
        { url, publishableKey: key },
        account,
        access,
      );
      return transport.bootstrap(event);
    },
    {
      url: local.API_URL,
      key: local.ANON_KEY,
      access: token(actors[0]),
      account: actors[0],
      event: senderEvent,
    },
  );
  assert.equal(verifiedSnapshot.cursor, 3);
  assert.equal(verifiedSnapshot.cases.length, 1);
  assert.equal(verifiedSnapshot.notes.length, 2);
  const receipts = await pages[0].evaluate(
    async ({ session, event, create }) => {
      const { teamCache } = await import("/src/local/team-cache.ts");
      const { queueTeamIntent } = await import("/src/local/team-outbox.ts");
      let rejected = false;
      try {
        await queueTeamIntent(session, event, create);
      } catch {
        rejected = true;
      }
      return {
        rejected,
        rows: await teamCache.deliveries
          .where("[accountId+eventId]")
          .equals([session.accountId, event])
          .toArray(),
      };
    },
    {
      session: senderFixture.session,
      event: senderEvent,
      create: senderFixture.create,
    },
  );
  assert.equal(receipts.rejected, true);
  assert.deepEqual(
    receipts.rows.map((r) => r.envelope.p_base_version).sort(),
    [0, 1, 2],
  );
  assert.ok(receipts.rows.every((r) => r.result));
  const lifecycle = await pages[0].evaluate(
    async ({ url, key, account, other, password, event }) => {
      const { createTeamAuth } = await import("/src/api/team-auth.ts");
      const { teamCache, requireActive } =
        await import("/src/local/team-cache.ts");
      const { queueTeamIntent, readTeamWorkspace } =
        await import("/src/local/team-outbox.ts");
      const owner = createTeamAuth({ url, publishableKey: key });
      try {
        const { error } = await owner.auth.signInWithPassword({
          email: `${account}@example.invalid`,
          password,
        });
        if (error) throw new Error("Local fixture login failed");
        const first = await owner.connect();
        await queueTeamIntent(first.session, event, {
          commandId: crypto.randomUUID(),
          caseId: crypto.randomUUID(),
          kind: "create",
          payload: { category: "Other", fault: "Retain across logout" },
        });
        const before = await readTeamWorkspace(first.session, event);
        const refreshed = await owner.auth.refreshSession();
        if (refreshed.error) throw new Error("Local refresh failed");
        const second = await owner.connect();
        await requireActive(first.session);
        const switchResult = await owner.auth.signInWithPassword({
          email: `${other}@example.invalid`,
          password,
        });
        if (switchResult.error) throw new Error("Local account switch failed");
        const switched = await owner.connect();
        let isolation = false;
        try {
          await switched.transport.bootstrap(event);
        } catch {
          isolation = true;
        }
        let oldHandleRejected = false;
        try {
          await requireActive(first.session);
        } catch {
          oldHandleRejected = true;
        }
        const otherPending = await teamCache.commands
          .where("[accountId+eventId]")
          .equals([other, event])
          .count();
        await owner.auth.signInWithPassword({
          email: `${account}@example.invalid`,
          password,
        });
        await owner.connect();
        await owner.signOut();
        let staleRejected = false;
        try {
          await requireActive(second.session);
        } catch {
          staleRejected = true;
        }
        const retained = await teamCache.commands
          .where("[accountId+eventId]")
          .equals([account, event])
          .count();
        let anonymousRejected = false;
        try {
          await owner.connect();
        } catch {
          anonymousRejected = true;
        }
        await owner.auth.signInWithPassword({
          email: `${account}@example.invalid`,
          password,
        });
        const recovered = await owner.connect();
        const after = await readTeamWorkspace(recovered.session, event);
        return {
          isolation,
          oldHandleRejected,
          otherPending,
          staleRejected,
          anonymousRejected,
          retained,
          before: before.pending.length,
          after: after.pending.length,
          changedGeneration:
            recovered.session.generation !== first.session.generation,
          cursor: (await recovered.transport.bootstrap(event)).cursor,
        };
      } finally {
        owner.dispose();
      }
    },
    {
      url: local.API_URL,
      key: local.ANON_KEY,
      account: actors[0],
      other: actors[1],
      password: authPassword,
      event: senderEvent,
    },
  );
  assert.deepEqual(lifecycle, {
    isolation: true,
    oldHandleRejected: true,
    otherPending: 0,
    staleRejected: true,
    anonymousRejected: true,
    retained: 1,
    before: 1,
    after: 1,
    changedGeneration: true,
    cursor: 3,
  });
  console.log(
    "PASS: real SDK login/refresh/logout/reauth preserve pending work and reject stale account generations",
  );
  // Exercise the rendered workspace against the same real local Auth/database.
  await pages[0].route("**/src/team/TeamApp.tsx*", async (route) => {
    const response = await route.fetch();
    const body = (await response.text())
      .replace(
        /import\.meta\.env\.VITE_SUPABASE_URL/g,
        JSON.stringify(local.API_URL),
      )
      .replace(
        /import\.meta\.env\.VITE_SUPABASE_PUBLISHABLE_KEY/g,
        JSON.stringify(local.ANON_KEY),
      );
    await route.fulfill({ response, body });
  });
  await pages[0].goto(
    `http://127.0.0.1:${server.httpServer.address().port}/events`,
  );
  await pages[0]
    .getByRole("button", { name: "Confirm existing sign-in" })
    .click();
  await pages[0].getByLabel("Event ID", { exact: true }).fill(senderEvent);
  await pages[0]
    .getByRole("button", { name: "Download event", exact: true })
    .click();
  await pages[0].getByRole("heading", { name: /^Ticket 1/ }).waitFor();
  await pages[0].getByText("Review event members", { exact: true }).click();
  const memberRoster = pages[0].getByRole("region", {
    name: "Event members",
    exact: true,
  });
  await memberRoster
    .getByRole("button", { name: "Refresh event members" })
    .click();
  await memberRoster.getByText(/^Event owner · /).waitFor();
  assert.match(await memberRoster.innerText(), /Membership version/);
  console.log(
    "PASS: rendered member roster reads authorized owner/version from real local Supabase",
  );
  await verifyWorkspaceMembership(pages[0], senderEvent, actors[2], rpc);

  await pages[0]
    .getByText("Review device work awaiting confirmation", { exact: true })
    .click();
  await pages[0].getByText("Retain across logout", { exact: true }).waitFor();
  await contexts[0].setOffline(true);
  await pages[0].getByLabel("Item category", { exact: true }).fill("Radio");
  await pages[0]
    .getByLabel("Fault description", { exact: true })
    .fill("Dial jammed");
  await pages[0]
    .getByRole("button", { name: "Save provisional intake" })
    .click();
  await pages[0].getByText("Dial jammed", { exact: true }).waitFor();
  const provisional = pages[0]
    .getByRole("listitem")
    .filter({ hasText: "Dial jammed" });
  await provisional
    .getByLabel("Handoff note", { exact: true })
    .fill("Keep the original dial");
  await provisional.getByRole("button", { name: "Save pending note" }).click();
  await pages[0].getByText("Keep the original dial", { exact: true }).waitFor();
  await pages[0].getByRole("button", { name: "Sync queued changes" }).click();
  await pages[0]
    .getByRole("alert")
    .filter({ hasText: "unavailable" })
    .waitFor();
  await verifyWorkspaceReconnect(pages[0], contexts[0]);
  await pages[0].getByRole("heading", { name: /^Ticket 3/ }).waitFor();
  await pages[0].getByText("Keep the original dial", { exact: true }).waitFor();
  assert.match(
    await pages[0]
      .getByText("queued changes on this device", { exact: false })
      .innerText(),
    /^0 queued/,
  );
  console.log(
    "PASS: rendered offline intake/dependent note survive failed sync and reconnect to real allocated tickets exactly once",
  );
  await verifyWorkspaceActions(pages[0], contexts[0], actors[0]);
  await contexts[0].setOffline(true);
  await pages[0]
    .getByRole("button", { name: "Refresh membership and queue" })
    .click();
  await pages[0]
    .getByRole("alert")
    .filter({ hasText: "unavailable" })
    .waitFor();
  assert.equal(
    await pages[0].getByRole("heading", { name: /^Ticket 1/ }).count(),
    0,
  );
  await contexts[0].setOffline(false);
  await pages[0].getByLabel("Event ID", { exact: true }).fill(randomUUID());
  await pages[0]
    .getByRole("button", { name: "Download event", exact: true })
    .click();
  await pages[0].getByRole("alert").filter({ hasText: "permission" }).waitFor();
  const retainedWorkspace = await pages[0].evaluate(
    async ({ account, event }) => {
      const { teamCache } = await import("/src/local/team-cache.ts");
      return {
        cases: (await teamCache.events.get([account, event])).snapshot.cases
          .length,
        pending: await teamCache.commands
          .where("[accountId+eventId]")
          .equals([account, event])
          .count(),
      };
    },
    { account: actors[0], event: senderEvent },
  );
  assert.deepEqual(retainedWorkspace, { cases: 3, pending: 0 });
  await pages[0].getByLabel("Event ID", { exact: true }).fill(senderEvent);
  await pages[0]
    .getByRole("button", { name: "Download event", exact: true })
    .click();
  await pages[0].getByRole("heading", { name: /^Ticket 1/ }).waitFor();
  await verifyWorkspaceConflict(pages[0], actors[0], senderEvent, (args) =>
    rpc(0, "apply_repair_command", args),
  );
  await verifyRepairSummary(pages[0], contexts[0], senderEvent, (args) =>
    rpc(0, "bootstrap_repair_event", args),
  );
  await verifyWorkspaceClosure(
    pages,
    contexts,
    actors,
    closureEvent,
    rpc,
    {
      config: { url: local.API_URL, publishableKey: local.ANON_KEY },
      accessToken: token(actors[1]),
    },
    sql,
  );
  await verifyWorkspaceDeletion(pages, actors, closureEvent, rpc, sql);
  await pages[0].getByLabel("Event ID", { exact: true }).fill(senderEvent);
  await pages[0]
    .getByRole("button", { name: "Download event", exact: true })
    .click();
  await pages[0].getByRole("heading", { name: /^Ticket 1/ }).waitFor();
  await verifyOfflineWorkspace(
    browser,
    local,
    actors,
    authPassword,
    offlineEvent,
    rpc,
    sql,
  );
  const otherTab = await contexts[0].newPage();
  await otherTab.goto(
    `http://127.0.0.1:${server.httpServer.address().port}/demo`,
  );
  await otherTab.evaluate(async () => {
    const { activateTeamAccount } = await import("/src/local/team-cache.ts");
    await activateTeamAccount(null);
  });
  // The entry fence now unmounts all account views, including recovery controls.
  await pages[0]
    .getByRole("alert")
    .filter({
      hasText:
        "Account or device storage changed. Confirm your sign-in again. Work is retained.",
    })
    .waitFor();
  assert.equal(
    await pages[0].getByRole("heading", { name: /^Ticket 1/ }).count(),
    0,
  );
  assert.equal(
    await pages[0]
      .getByRole("region", { name: "Repair summary export" })
      .count(),
    0,
  );
  await otherTab.close();
  if (measureEnvelope)
    await measureEventEnvelope(
      pages[0],
      browser,
      local,
      actors,
      token,
      envelopeEvent,
      sql,
    );
  console.log(
    "PASS: rendered workspace downloads real event and provisional work; offline/unauthorized reads and cross-tab invalidation hide stale authority without deleting recovery data",
  );
  console.log(
    "PASS: real sender retries lost create/note responses across reload, orders dependent notes, retains receipts and allocates one ticket",
  );
} finally {
  await browser?.close();
  await server.close();
  sql(
    `begin;delete from private.deleted_events where event_id='${closureEvent}';delete from public.event_changes where event_id in ('${event}','${senderEvent}','${discoveryEvent}','${closureEvent}','${offlineEvent}','${envelopeEvent}','${receiptEvent}');delete from public.applied_commands where event_id in ('${event}','${senderEvent}','${discoveryEvent}','${closureEvent}','${offlineEvent}','${envelopeEvent}','${receiptEvent}');delete from public.case_notes where event_id in ('${event}','${senderEvent}','${discoveryEvent}','${closureEvent}','${offlineEvent}','${envelopeEvent}','${receiptEvent}');delete from public.repair_cases where event_id in ('${event}','${senderEvent}','${discoveryEvent}','${closureEvent}','${offlineEvent}','${envelopeEvent}','${receiptEvent}');delete from public.event_members where event_id in ('${event}','${senderEvent}','${discoveryEvent}','${closureEvent}','${offlineEvent}','${envelopeEvent}','${receiptEvent}');delete from public.events where id in ('${event}','${senderEvent}','${discoveryEvent}','${closureEvent}','${offlineEvent}','${envelopeEvent}','${receiptEvent}');delete from auth.users where id in (${actors.map((id) => `'${id}'`).join(",")});commit;`,
  );
}
