import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";

const args = [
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
];
function sql(query) {
  const result = spawnSync("docker", args, { input: query, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}
function concurrent(query) {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", args);
    let output = "";
    child.stderr.on("data", (data) => {
      output += data;
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, output }));
    child.stdin.end(query);
  });
}
const owner = randomUUID();
const volunteers = [randomUUID(), randomUUID()];
const event = randomUUID();
const cases = [randomUUID(), randomUUID()];
const createId = randomUUID();
const auth = (actor) =>
  `set local role authenticated; select set_config('request.jwt.claim.sub','${actor}',true);`;
const command = (actor, id, caseId, kind, base, payload = {}) =>
  `begin; ${auth(actor)} select public.apply_repair_command('${event}','${id}','${caseId}',${base},'${kind}','${JSON.stringify(payload)}'); commit;`;
try {
  sql(`insert into auth.users(id) values ('${owner}'), ('${volunteers[0]}'), ('${volunteers[1]}');
    begin; ${auth(owner)}
    select public.create_event('${event}','Synthetic command races',current_date,'UTC');
    select public.set_event_member('${event}','${volunteers[0]}',0,'repairer');
    select public.set_event_member('${event}','${volunteers[1]}',1,'repairer'); commit;`);
  const create = command(owner, createId, cases[0], "create", 0, {
    category: "Audio",
    fault: "No sound",
  });
  const retries = await Promise.all([concurrent(create), concurrent(create)]);
  assert.ok(retries.every(({ code }) => code === 0));
  assert.equal(
    sql(`select count(*) from public.repair_cases where event_id='${event}'`),
    "1",
  );
  assert.equal(
    sql(`select next_ticket_no from public.events where id='${event}'`),
    "2",
  );
  console.log(
    "PASS: concurrent create retries allocate one ticket and receipt",
  );
  const claims = await Promise.all(
    volunteers.map((actor) =>
      concurrent(command(actor, randomUUID(), cases[0], "claim", 1)),
    ),
  );
  assert.ok(claims.every(({ code }) => code === 0));
  assert.equal(
    sql(
      `select count(*) from public.applied_commands where event_id='${event}'`,
    ),
    "2",
  );
  const winner = sql(
    `select assigned_to from public.repair_cases where id='${cases[0]}'`,
  );
  assert.ok(volunteers.includes(winner));
  assert.equal(
    sql(`select version from public.repair_cases where id='${cases[0]}'`),
    "2",
  );
  console.log("PASS: real concurrent claims confirm exactly one owner");
  const noteId = randomUUID();
  const note = command(winner, noteId, cases[0], "note", 2, {
    body: "Synthetic handoff",
  });
  const notes = await Promise.all([concurrent(note), concurrent(note)]);
  assert.ok(notes.every(({ code }) => code === 0));
  assert.equal(
    sql(`select count(*) from public.case_notes where event_id='${event}'`),
    "1",
  );
  assert.equal(
    sql(`select change_seq from public.events where id='${event}'`),
    "3",
  );
  console.log("PASS: concurrent lost-response note retries append once");

  // Keep the first writer uncommitted, then prove readers cannot skip its cursor.
  const held = spawn("docker", args);
  let heldOutput = "";
  const ready = new Promise((resolve, reject) => {
    held.stdout.on("data", (data) => {
      heldOutput += data;
      if (heldOutput.includes("writer-ready")) resolve();
    });
    held.on("error", reject);
    held.on("close", (code) =>
      reject(new Error(`writer exited early: ${code}`)),
    );
  });
  const finished = new Promise((resolve, reject) => {
    let errors = "";
    held.stderr.on("data", (data) => {
      errors += data;
    });
    held.on("error", reject);
    held.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error(errors)),
    );
  });
  held.stdin.write(`begin; ${auth(owner)}
    select public.apply_repair_command('${event}','${randomUUID()}','${cases[1]}',0,'create','{"category":"Tool","fault":"Stopped"}');
    select 'writer-ready';\n`);
  const timeout = setTimeout(() => held.kill(), 10000);
  try {
    await ready;
    const visible = JSON.parse(
      sql(
        `begin; ${auth(owner)} select public.pull_repair_changes('${event}',3); commit;`,
      )
        .split("\n")
        .at(-1),
    );
    assert.equal(visible.cursor, 3);
    assert.deepEqual(visible.changes, []);
    const snapshot = JSON.parse(
      sql(
        `begin; ${auth(owner)} select public.bootstrap_repair_event('${event}'); commit;`,
      )
        .split("\n")
        .at(-1),
    );
    assert.equal(snapshot.cursor, 3);
    assert.equal(snapshot.cases.length, 1);
    assert.equal(snapshot.cases[0].version, 3);
    assert.equal(snapshot.notes.length, 1);
    const second = concurrent(
      command(owner, randomUUID(), cases[0], "archive", 3),
    );
    held.stdin.end("commit;\n");
    await finished;
    assert.equal((await second).code, 0);
    const feed = JSON.parse(
      sql(
        `begin; ${auth(owner)} select public.pull_repair_changes('${event}',3); commit;`,
      )
        .split("\n")
        .at(-1),
    );
    assert.deepEqual(
      feed.changes.map((change) => change.seq),
      [4, 5],
    );
    assert.equal(feed.cursor, 5);
    const finalSnapshot = JSON.parse(
      sql(
        `begin; ${auth(owner)} select public.bootstrap_repair_event('${event}'); commit;`,
      )
        .split("\n")
        .at(-1),
    );
    assert.equal(finalSnapshot.cursor, 5);
    assert.deepEqual(
      finalSnapshot.cases.map((c) => c.id),
      [cases[1]],
    );
    assert.deepEqual(finalSnapshot.notes, []);

    assert.equal(feed.changes[1].data.tombstone, true);
    assert.equal(
      sql(
        `select string_agg(ticket_no::text,',' order by ticket_no) from public.repair_cases where event_id='${event}'`,
      ),
      "1,2",
    );
    console.log(
      "PASS: uncommitted cursor hidden; serialized commits retain both changes and tombstone",
    );
  } finally {
    clearTimeout(timeout);
    held.kill();
  }
} finally {
  sql(`begin;
    delete from public.event_changes where event_id='${event}';
    delete from public.applied_commands where event_id='${event}';
    delete from public.case_notes where event_id='${event}';
    delete from public.repair_cases where event_id='${event}';
    delete from public.event_members where event_id='${event}';
    delete from public.events where id='${event}';
    delete from auth.users where id in ('${owner}','${volunteers[0]}','${volunteers[1]}'); commit;`);
}
