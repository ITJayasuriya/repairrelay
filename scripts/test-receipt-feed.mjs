import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// Caller owns a random disposable event and its outer finally cleanup.
export async function verifyReceiptFeed(
  page,
  local,
  account,
  access,
  rpc,
  event,
) {
  assert.equal(local.API_URL, "http://127.0.0.1:54321");
  assert.equal(
    (
      await rpc(0, "create_event", {
        p_event_id: event,
        p_title: "Synthetic receipt continuity",
        p_event_date: "2026-12-31",
        p_timezone: "UTC",
      })
    ).http,
    200,
  );
  const cases = [randomUUID(), randomUUID()];
  const apply = async (caseId, kind, payload, baseVersion) => {
    const result = await rpc(0, "apply_repair_command", {
      p_schema_version: 1,
      p_event_id: event,
      p_command_id: randomUUID(),
      p_case_id: caseId,
      p_kind: kind,
      p_payload: payload,
      p_base_version: baseVersion,
    });
    assert.equal(result.http, 200);
    assert.equal(result.data.status, "applied");
    return result.data;
  };
  for (const id of cases)
    await apply(id, "create", { category: "Other", fault: "Synthetic" }, 0);
  const bootstrap = await rpc(0, "bootstrap_repair_event", {
    p_event_id: event,
  });
  assert.equal(bootstrap.http, 200);
  // Another device commits unseen content and a tombstone after our download.
  await apply(cases[1], "archive", {}, 1);
  await apply(cases[0], "note", { body: "Other device context" }, 1);
  const result = await page.evaluate(
    async ({ url, key, account, access, event, caseId, bootstrap }) => {
      const { activateTeamAccount, cacheTeamBootstrap, teamCache } =
        await import("/src/local/team-cache.ts");
      const { queueTeamIntent, readTeamWorkspace } =
        await import("/src/local/team-outbox.ts");
      const { syncTeamEvent } = await import("/src/sync/team-sync.ts");
      const { createTeamTransport } =
        await import("/src/api/team-transport.ts");
      const session = await activateTeamAccount(account);
      await cacheTeamBootstrap(session, event, bootstrap);
      const transport = await createTeamTransport(
        { url, publishableKey: key },
        account,
        access,
      );
      const after = [];
      const counted = {
        ...transport,
        pull: (eventId, cursor) => {
          after.push(cursor);
          return transport.pull(eventId, cursor);
        },
      };
      const note = () => ({
        commandId: crypto.randomUUID(),
        caseId,
        kind: "note",
        payload: { body: "Retained device context" },
      });
      await queueTeamIntent(session, event, note());
      await syncTeamEvent(session, event, counted);
      const gap = await readTeamWorkspace(session, event);
      const gapPulls = [...after];
      after.length = 0;
      const original = note();
      await queueTeamIntent(session, event, original);
      let injected = false,
        failed = false;
      const failCacheWrite = (_modifications, key) => {
        if (key[0] === account && key[1] === event && !injected) {
          injected = true;
          throw new DOMException(
            "Injected cache write failure",
            "QuotaExceededError",
          );
        }
      };
      teamCache.events.hook("updating", failCacheWrite);
      try {
        await syncTeamEvent(session, event, counted);
      } catch {
        failed = true;
      } finally {
        teamCache.events.hook("updating").unsubscribe(failCacheWrite);
      }
      const retained = await readTeamWorkspace(session, event);
      const frozenBefore = await teamCache.deliveries.get([
        account,
        event,
        original.commandId,
      ]);
      await syncTeamEvent(session, event, counted);
      const recovered = await readTeamWorkspace(session, event);
      const frozenAfter = await teamCache.deliveries.get([
        account,
        event,
        original.commandId,
      ]);
      const recoveredPulls = [...after];
      const readsBeforeCommit = [];
      const readsBetweenSends = [];
      const controlsBeforeCommit = [];
      const leasesBetweenSends = [];
      let receiptReturned = false,
        snapshotReads = 0,
        controlReads = 0,
        leaseWrites = 0,
        sinceReceipt = false,
        transitionReads = 0;
      const countRead = (row) => {
        if (receiptReturned) snapshotReads++;
        if (sinceReceipt) transitionReads++;
        return row;
      };
      const countControlRead = (row) => {
        if (receiptReturned) controlReads++;
        return row;
      };
      const countLeaseWrite = () => {
        if (sinceReceipt) leaseWrites++;
      };
      const countCommit = () => {
        if (receiptReturned) {
          readsBeforeCommit.push(snapshotReads);
          controlsBeforeCommit.push(controlReads);
          receiptReturned = false;
        }
      };
      teamCache.events.hook("reading", countRead);
      teamCache.events.hook("updating", countCommit);
      teamCache.control.hook("reading", countControlRead);
      teamCache.leases.hook("updating", countLeaseWrite);
      try {
        for (let index = 0; index < 2; index++)
          await queueTeamIntent(session, event, note());
        await syncTeamEvent(session, event, {
          ...counted,
          apply: async (envelope) => {
            if (sinceReceipt) {
              readsBetweenSends.push(transitionReads);
              leasesBetweenSends.push(leaseWrites);
            }
            sinceReceipt = false;
            const result = await transport.apply(envelope);
            snapshotReads = 0;
            controlReads = 0;
            leaseWrites = 0;
            receiptReturned = true;
            transitionReads = 0;
            sinceReceipt = true;
            return result;
          },
        });
      } finally {
        teamCache.events.hook("reading").unsubscribe(countRead);
        teamCache.events.hook("updating").unsubscribe(countCommit);
        teamCache.control.hook("reading").unsubscribe(countControlRead);
        teamCache.leases.hook("updating").unsubscribe(countLeaseWrite);
      }
      return {
        readsBeforeCommit,
        readsBetweenSends,
        controlsBeforeCommit,
        leasesBetweenSends,
        gap,
        gapPulls,
        after: recoveredPulls,
        injected,
        failed,
        retained,
        recovered,
        sameEnvelope:
          JSON.stringify(frozenBefore.envelope) ===
          JSON.stringify(frozenAfter.envelope),
        recoveredCommand:
          frozenAfter.envelope.p_command_id === original.commandId,
        resultSeq: frozenAfter.result.seq,
      };
    },
    {
      url: local.API_URL,
      key: local.ANON_KEY,
      account,
      access,
      event,
      caseId: cases[0],
      bootstrap: bootstrap.data,
    },
  );
  assert.deepEqual(result.gapPulls, [2, 5]);
  assert.equal(result.gap.snapshot.cursor, 5);
  assert.equal(result.gap.snapshot.cases.length, 1);
  assert.equal(result.gap.snapshot.cases[0].id, cases[0]);
  assert.equal(result.gap.snapshot.notes.length, 2);
  assert.equal(result.gap.pending.length, 0);
  console.log(
    "PASS: receipt sequence gap pulls unseen real Postgres note/tombstone without skipping committed changes",
  );
  assert.equal(result.injected, true);
  assert.equal(result.failed, true);
  assert.equal(result.retained.snapshot.cursor, 5);
  assert.equal(result.retained.pending.length, 1);
  assert.equal(result.recovered.snapshot.cursor, 6);
  assert.equal(result.recovered.snapshot.notes.length, 3);
  assert.equal(result.recovered.pending.length, 0);
  assert.deepEqual(result.after, [6]);
  assert.equal(result.sameEnvelope, true);
  assert.equal(result.recoveredCommand, true);
  assert.equal(result.resultSeq, 6);
  assert.equal(result.readsBeforeCommit.length, 2);
  assert.ok(result.readsBeforeCommit.every((reads) => reads === 1));
  assert.deepEqual(result.readsBetweenSends, [1]);
  assert.deepEqual(result.controlsBeforeCommit, [2, 2]);
  assert.deepEqual(result.leasesBetweenSends, [2]);
  console.log(
    "PASS: adjacent receipts reuse the one transaction-validated workspace for canonical cache and outbox acknowledgment",
  );
  const server = await rpc(0, "bootstrap_repair_event", { p_event_id: event });
  assert.equal(server.http, 200);
  assert.equal(server.data.cursor, 8);
  assert.equal(server.data.notes.length, 5);
  console.log(
    "PASS: failed adjacent-receipt IndexedDB cache commit retains frozen request; real server retry recovers once without another feed round trip",
  );
}
