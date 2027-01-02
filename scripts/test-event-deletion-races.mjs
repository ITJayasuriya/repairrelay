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
function sql(input) {
  const result = spawnSync("docker", args, { input, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}
function concurrent(input) {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", args);
    let stdout = "",
      stderr = "";
    child.stdout.on("data", (data) => (stdout += data));
    child.stderr.on("data", (data) => (stderr += data));
    child.on("error", reject);
    child.on("close", (code) =>
      resolve({ code, stdout: stdout.trim(), stderr }),
    );
    child.stdin.end(input);
  });
}
const owner = randomUUID(),
  event = randomUUID(),
  command = randomUUID();
const auth = `set local role authenticated; select set_config('request.jwt.claim.sub','${owner}',true);`;
const erase = `select public.delete_repair_event('${event}','${command}',1,0);`;
const create = `select public.create_event('${event}','Synthetic deletion race',current_date,'UTC');`;
try {
  sql(
    `insert into auth.users(id) values('${owner}');begin;${auth}${create}select public.close_repair_event('${event}',gen_random_uuid(),0,0);commit;`,
  );
  const results = await Promise.all([
    concurrent(`begin;${auth}${erase}select pg_sleep(0.3);commit;`),
    concurrent(`begin;${auth}${erase}commit;`),
    concurrent(`begin;${auth}${create}commit;`),
  ]);
  assert.ok(results.slice(0, 2).every((r) => r.code === 0));
  const receipts = results
    .slice(0, 2)
    .map((r) =>
      JSON.parse(r.stdout.split("\n").find((line) => line.startsWith("{"))),
    );
  assert.deepEqual(receipts[0], receipts[1]);
  assert.equal(receipts[0].status, "deleted");
  assert.equal(
    sql(`select count(*) from public.events where id='${event}'`),
    "0",
  );
  assert.equal(
    sql(
      `select count(*) from private.deleted_events where event_id='${event}'`,
    ),
    "1",
  );
  if (results[2].code !== 0)
    assert.match(results[2].stderr, /event_identity_retired/);
  const retry = await concurrent(`begin;${auth}${create}commit;`);
  assert.notEqual(retry.code, 0);
  assert.match(retry.stderr, /event_identity_retired/);
  console.log(
    "PASS: concurrent deletion retries return one identical receipt; racing and later create retries cannot resurrect the retired event",
  );
} finally {
  sql(
    `begin;delete from public.events where id='${event}';delete from private.deleted_events where event_id='${event}';delete from auth.users where id='${owner}';commit;`,
  );
}
