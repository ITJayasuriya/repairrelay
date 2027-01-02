import { z } from "zod";
import { caseSchema, type RepairCase } from "./case";
import { parseTeamBootstrap, type TeamSnapshot } from "../api/team-contract";

export type SummarySource =
  | { mode: "demo"; cases: RepairCase[] }
  | {
      mode: "team";
      snapshot: TeamSnapshot;
      pendingCount: number;
      membershipPending: boolean;
    };
export const summaryMetadataSchema = z.object({
  eventDate: z.iso.date(),
  country: z
    .string()
    .trim()
    .regex(/^[A-Z]{3}$/, "Enter a three-letter country code, such as LKA."),
  provider: z.string().trim().min(1).max(120),
});
const rowSchema = z.object({
  id: z.uuid(),
  partner_product_category: z.enum(["Small electrical", "Electronics"]),
  problem: z.string().min(1).max(500),
  repair_status: z.enum(["Unknown", "Fixed", "Repairable", "End of life"]),
  event_date: z.iso.date(),
  country: summaryMetadataSchema.shape.country,
  data_provider: summaryMetadataSchema.shape.provider,
});
const repairStatus = {
  repaired: "Fixed",
  repairable: "Repairable",
  "end-of-life": "End of life",
} as const;

// Quote every cell and neutralize spreadsheet formulas, including leading whitespace.
function csvCell(value: string) {
  const safe =
    /^[\s]*[=+\-@]/.test(value) || /^[\t\r\n]/.test(value)
      ? `'${value}`
      : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function buildRepairSummary(
  source: SummarySource,
  input: unknown,
  generatedAt = new Date().toISOString(),
) {
  const metadata = summaryMetadataSchema.parse(input);
  z.iso.datetime().parse(generatedAt);
  const data =
    source.mode === "demo"
      ? { ...source, cases: z.array(caseSchema).parse(source.cases) }
      : {
          ...source,
          snapshot: parseTeamBootstrap(
            source.snapshot,
            source.snapshot.event.id,
          ),
          pendingCount: z
            .number()
            .int()
            .nonnegative()
            .max(500)
            .parse(source.pendingCount),
        };
  if (
    data.mode === "team" &&
    metadata.eventDate !== data.snapshot.event.event_date
  )
    throw new Error("Use the confirmed event date.");
  const repairs = data.mode === "demo" ? data.cases : data.snapshot.cases;
  if (new Set(repairs.map((r) => r.id)).size !== repairs.length)
    throw new Error("Duplicate repair identity.");
  const rows: z.infer<typeof rowSchema>[] = [];
  const excluded: { id: string; category: string }[] = [];
  for (const repair of [...repairs].sort((a, b) => a.id.localeCompare(b.id))) {
    if (
      repair.category !== "Small electrical" &&
      repair.category !== "Electronics"
    ) {
      excluded.push({ id: repair.id, category: repair.category });
      continue;
    }
    rows.push(
      rowSchema.parse({
        id: repair.id,
        partner_product_category: repair.category,
        problem: repair.fault,
        repair_status:
          repair.outcome === null ? "Unknown" : repairStatus[repair.outcome],
        event_date: metadata.eventDate,
        country: metadata.country,
        data_provider: metadata.provider,
      }),
    );
  }
  const columns = rowSchema.keyof().options;
  const csv =
    [
      columns.map(csvCell).join(","),
      ...rows.map((row) => columns.map((key) => csvCell(row[key])).join(",")),
    ].join("\r\n") + "\r\n";
  return {
    rows,
    csv,
    manifest: {
      format: "repairrelay-ords-summary",
      standard: {
        name: "Open Repair Data Standard",
        version: "0.3",
        url: "https://standard.openrepair.org/standard.html",
      },
      mapping_version: 1,
      generated_at: generatedAt,
      source:
        data.mode === "team"
          ? {
              mode: "team",
              event_id: data.snapshot.event.id,
              cursor: data.snapshot.cursor,
              event_status: data.snapshot.event.status,
              pending_commands_excluded: data.pendingCount,
              membership_request_pending: data.membershipPending,
            }
          : { mode: "demo", synthetic: true, authority: "device-only" },
      metadata,
      included_count: rows.length,
      excluded,
      mapping: {
        repaired: "Fixed",
        repairable: "Repairable",
        "end-of-life": "End of life",
        no_outcome: "Unknown; queue status never implies an outcome",
        categories:
          "Only Small electrical and Electronics are included; original category retained. Optional ORDS product category is omitted rather than guessed.",
        problem:
          "Original reported fault; handoff notes and account identities omitted",
        csv: "UTF-8, quoted cells, CRLF rows; formula-like cells prefixed with an apostrophe, including leading whitespace",
      },
      limitations: [
        "Device snapshot at preparation time; other devices and later changes are not included. Refresh/sync and prepare again for current server data.",
        "Excluded categories remain in the full backup/recovery record. This summary is not a restorable backup.",
        "Country has three-letter shape validation; the organiser must verify the actual ISO3166-1 alpha-3 code and provider identity.",
        "Local download only. No public dataset publication, licence grant, ORA affiliation or certification is implied. Review licensing before sharing.",
      ],
    },
  };
}
