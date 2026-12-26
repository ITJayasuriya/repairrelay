import { describe, expect, it } from "vitest";
import { buildRepairSummary, type SummarySource } from "./repair-summary";
import { applyDemoCommand, type RepairCase } from "./case";
import { parseTeamBootstrap } from "../api/team-contract";

const at = "2026-12-26T12:00:00.000Z";
const metadata = {
  eventDate: "2026-12-26",
  country: "LKA",
  provider: "Synthetic workshop",
};
const intake = (): RepairCase =>
  applyDemoCommand(undefined, {
    id: crypto.randomUUID(),
    caseId: crypto.randomUUID(),
    baseVersion: 0,
    at,
    action: {
      kind: "intake",
      payload: {
        category: "Small electrical",
        fault: 'Kettle, with a "loose" switch\nNeeds diagnosis',
      },
    },
  });
function team(cases: RepairCase[]): SummarySource {
  const eventId = crypto.randomUUID(),
    accountId = crypto.randomUUID();
  return {
    mode: "team",
    pendingCount: 2,
    membershipPending: true,
    snapshot: parseTeamBootstrap(
      {
        schema_version: 1,
        role: "coordinator",
        cursor: 7,
        event: {
          id: eventId,
          owner_id: accountId,
          title: "Synthetic workshop",
          event_date: metadata.eventDate,
          timezone: "Asia/Colombo",
          status: "closed",
          membership_version: 1,
          change_seq: 7,
          next_ticket_no: 10,
          created_at: at,
        },
        cases: cases.map((repair, i) => ({
          id: repair.id,
          event_id: eventId,
          ticket_no: i + 1,
          category: repair.category,
          fault: repair.fault,
          assigned_to: accountId,
          status: repair.status,
          outcome: repair.outcome,
          version: repair.version,
          archived_at: null,
        })),
        notes: [],
      },
      eventId,
    ),
  };
}
describe("ORDS 0.3 repair summary", () => {
  it("maps explicit outcomes, retaining unknown even while work is in progress", () => {
    const explicitOutcomes: RepairCase["outcome"][] = [
      null,
      "repaired",
      "repairable",
      "end-of-life",
    ];
    const repairs = explicitOutcomes.map((outcome): RepairCase => ({
      ...intake(),
      outcome,
      status:
        outcome === "end-of-life"
          ? "unrepairable"
          : outcome
            ? "completed"
            : "in-progress",
    }));
    const result = buildRepairSummary(
      { mode: "demo", cases: repairs },
      metadata,
      at,
    );
    expect(result.rows.map((row) => row.repair_status).sort()).toEqual([
      "End of life",
      "Fixed",
      "Repairable",
      "Unknown",
    ]);
    expect(result.manifest.standard.version).toBe("0.3");
    expect(result.manifest.source).toEqual({
      mode: "demo",
      synthetic: true,
      authority: "device-only",
    });
    expect(repairs[0]!.outcome).toBeNull();
  });
  it("lists exclusions without pretending non-electrical categories have an ORDS category", () => {
    const repairs: RepairCase[] = [
      intake(),
      { ...intake(), category: "Electronics" },
      ...(["Textiles", "Mechanical", "Other"] as const).map((category) => ({
        ...intake(),
        category,
      })),
    ];
    const result = buildRepairSummary(
      { mode: "demo", cases: repairs },
      metadata,
      at,
    );
    expect(result.rows).toHaveLength(2);
    expect(result.manifest.excluded.map((row) => row.category).sort()).toEqual([
      "Mechanical",
      "Other",
      "Textiles",
    ]);
    expect(result.csv).not.toContain("product_category_id");
    expect(result.rows.map((row) => row.id).sort()).toEqual(
      repairs
        .slice(0, 2)
        .map((row) => row.id)
        .sort(),
    );
  });
  it("quotes delimiters/newlines and neutralizes spreadsheet formulas without changing preview values", () => {
    const result = buildRepairSummary(
      { mode: "demo", cases: [intake()] },
      { ...metadata, provider: "=SUM(1,2)" },
      at,
    );
    expect(result.csv).toContain(
      '"Kettle, with a ""loose"" switch\nNeeds diagnosis"',
    );
    expect(result.csv).toContain('"\'=SUM(1,2)"');
    expect(result.rows[0]!.data_provider).toBe("=SUM(1,2)");
    expect(result.csv.endsWith("\r\n")).toBe(true);
    for (const fault of [
      "=1+1",
      "+1",
      "-1",
      "@SUM(A1)",
      "\t=1",
      "\ntext",
      "  =1",
    ]) {
      const source = team([intake()]);
      if (source.mode !== "team") throw new Error("Fixture");
      source.snapshot.cases[0]!.fault = fault;
      expect(buildRepairSummary(source, metadata, at).csv).toContain(
        `"'${fault}"`,
      );
    }
  });
  it("discloses team snapshot/cursor and omitted work without exporting account identities or notes", () => {
    const repair = {
      ...intake(),
      status: "completed" as const,
      outcome: "repaired" as const,
    };
    const source = team([repair]);
    if (source.mode !== "team") throw new Error("Fixture");
    const author = source.snapshot.event.owner_id;
    source.snapshot.notes.push({
      id: crypto.randomUUID(),
      event_id: source.snapshot.event.id,
      case_id: repair.id,
      author_id: author,
      body: "Internal handoff text",
      created_at: at,
    });
    const result = buildRepairSummary(source, metadata, at);
    expect(result.manifest.source).toMatchObject({
      mode: "team",
      cursor: 7,
      event_status: "closed",
      pending_commands_excluded: 2,
      membership_request_pending: true,
    });
    expect(JSON.stringify(result)).not.toContain(author);
    expect(JSON.stringify(result)).not.toContain("Internal handoff text");
    expect(result.rows[0]!.repair_status).toBe("Fixed");
    expect(() =>
      buildRepairSummary(source, { ...metadata, eventDate: "2026-12-25" }, at),
    ).toThrow("confirmed event date");
    source.snapshot.cursor = 8;
    expect(() => buildRepairSummary(source, metadata, at)).toThrow("bootstrap");
  });
  it("fails invalid metadata, duplicate identities and damaged records instead of making a partial file", () => {
    const source: SummarySource = { mode: "demo", cases: [intake()] };
    for (const patch of [
      { country: "lk" },
      { eventDate: "2026-02-30" },
      { provider: " " },
      { provider: "x".repeat(121) },
    ])
      expect(() =>
        buildRepairSummary(source, { ...metadata, ...patch }, at),
      ).toThrow();
    expect(() =>
      buildRepairSummary(
        { mode: "demo", cases: [source.cases[0]!, source.cases[0]!] },
        metadata,
        at,
      ),
    ).toThrow("Duplicate");
    source.cases[0]!.fault = "";
    expect(() => buildRepairSummary(source, metadata, at)).toThrow();
    expect(
      buildRepairSummary({ mode: "demo", cases: [] }, metadata, at).rows,
    ).toEqual([]);
  });
});
