import { z } from "zod";
import {
  deleteEventSchema,
  parseEventDeleteReceipt,
  type TeamEventDeleteTransport,
} from "./team-event-delete";
import type { TeamTransport } from "../sync/team-sync";
import { teamEventSchema } from "./team-contract";
import {
  closeEventSchema,
  parseEventCloseReceipt,
  type TeamEventCloseTransport,
} from "./team-event-close";
import {
  createEventSchema,
  parseEventList,
  type TeamEventTransport,
} from "./team-events";

import {
  parseTeamRoster,
  parseMembershipVersion,
  setMemberSchema,
  type TeamMemberTransport,
} from "./team-members";

import { TeamRequestError } from "./team-error";
import { requireTeamProtocol } from "./team-protocol";
export { TeamRequestError } from "./team-error";

// A pass captures one token. Never read a mutable SDK session while dispatching.
// Verify identity with Auth, rather than trusting a decoded JWT or cached user.
export async function createTeamTransport(
  config: { url: string; publishableKey: string },
  accountId: string,
  accessToken: string,
) {
  z.uuid().parse(accountId);
  const url = teamConnectionUrl(config);
  if (!accessToken) throw new Error("Missing team access token.");
  const headers = Object.freeze({
    apikey: config.publishableKey,
    Authorization: `Bearer ${accessToken}`,
    "Content-Type": "application/json",
  });
  const request = async (path: string, args?: object): Promise<unknown> => {
    try {
      const response = await fetch(`${url.origin}${path}`, {
        method: args ? "POST" : "GET",
        headers,
        body: args ? JSON.stringify(args) : undefined,
        signal: AbortSignal.timeout(15000),
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
      });
      if (!response.ok) {
        if (
          response.status === 404 &&
          path === "/rest/v1/rpc/read_repair_protocol"
        )
          throw new TeamRequestError("update_required");
        // PostgREST also exposes terminal domain/serialization rejections as 500.
        if (response.status === 500) {
          const failure = z.object({ code: z.string() }).safeParse(
            await response
              .clone()
              .json()
              .catch(() => null),
          );
          if (
            failure.success &&
            ((path === "/rest/v1/rpc/set_event_member" &&
              failure.data.code === "40001") ||
              ([
                "/rest/v1/rpc/apply_repair_command",
                "/rest/v1/rpc/close_repair_event",
                "/rest/v1/rpc/delete_repair_event",
                "/rest/v1/rpc/set_event_member",
              ].includes(path) &&
                failure.data.code === "55000"))
          )
            throw new TeamRequestError("rejected");
        }
        throw new TeamRequestError(
          response.status === 401 ||
            (response.status === 403 && path === "/auth/v1/user")
            ? "authentication"
            : response.status === 403
              ? "permission"
              : response.status === 429 || response.status >= 500
                ? "unavailable"
                : "rejected",
        );
      }
      return await response.json();
    } catch (error) {
      // Never expose response payloads, tokens or repair text in diagnostics.
      if (error instanceof TeamRequestError) throw error;
      throw new TeamRequestError("unavailable");
    }
  };
  const user = z.object({ id: z.uuid() }).parse(await request("/auth/v1/user"));
  if (user.id !== accountId) throw new TeamRequestError("authentication");
  requireTeamProtocol(await request("/rest/v1/rpc/read_repair_protocol", {}));
  const transport: TeamTransport &
    TeamEventTransport &
    TeamMemberTransport & {
      bootstrap: (eventId: string) => Promise<unknown>;
    } & TeamEventCloseTransport &
    TeamEventDeleteTransport = {
    accountId: user.id,
    deleteEvent: async (input) => {
      const value = deleteEventSchema.parse(input);
      return parseEventDeleteReceipt(
        await request("/rest/v1/rpc/delete_repair_event", {
          p_event_id: value.eventId,
          p_command_id: value.commandId,
          p_expected_change_seq: value.expectedChangeSeq,
          p_expected_membership_version: value.expectedMembershipVersion,
        }),
        value,
        user.id,
      );
    },
    closeEvent: async (input) => {
      const value = closeEventSchema.parse(input);
      return parseEventCloseReceipt(
        await request("/rest/v1/rpc/close_repair_event", {
          p_event_id: value.eventId,
          p_command_id: value.commandId,
          p_expected_change_seq: value.expectedChangeSeq,
          p_expected_membership_version: value.expectedMembershipVersion,
        }),
        value,
      );
    },
    listEvents: async (after) => {
      const cursor =
        after === undefined ? undefined : z.uuid().parse(after).toLowerCase();
      return parseEventList(
        await request(
          `/rest/v1/events?select=*&order=id.asc&limit=50${cursor ? `&id=gt.${cursor}` : ""}`,
        ),
        cursor,
      );
    },
    createEvent: async (input) => {
      // The caller retains this UUID and input before sending; never allocate on retry.
      const value = createEventSchema.parse(input);
      const event = teamEventSchema.parse(
        await request("/rest/v1/rpc/create_event", {
          p_event_id: value.id,
          p_title: value.title,
          p_event_date: value.eventDate,
          p_timezone: value.timezone,
        }),
      );
      if (
        event.id.toLowerCase() !== value.id.toLowerCase() ||
        event.owner_id !== user.id ||
        event.title !== value.title ||
        event.event_date !== value.eventDate ||
        event.timezone !== value.timezone
      )
        throw new Error("Inconsistent created event.");
      return event;
    },
    readMembers: async (eventId, after) => {
      const id = z.uuid().parse(eventId).toLowerCase();
      const cursor =
        after === undefined ? undefined : z.uuid().parse(after).toLowerCase();
      return parseTeamRoster(
        await request("/rest/v1/rpc/read_event_members", {
          p_event_id: id,
          p_after: cursor ?? null,
        }),
        id,
        cursor,
      );
    },
    setMember: async (input) => {
      const value = setMemberSchema.parse(input);
      return parseMembershipVersion(
        await request("/rest/v1/rpc/set_event_member", {
          p_event_id: value.eventId,
          p_user_id: value.userId,
          p_expected_version: value.expectedVersion,
          p_role: value.role,
        }),
        value.expectedVersion,
      );
    },
    apply: (envelope) => request("/rest/v1/rpc/apply_repair_command", envelope),
    pull: (eventId, after) =>
      request("/rest/v1/rpc/pull_repair_changes", {
        p_event_id: eventId,
        p_after: after,
        p_limit: 100,
      }),
    bootstrap: (eventId) =>
      request("/rest/v1/rpc/bootstrap_repair_event", {
        p_event_id: eventId,
      }),
  };
  return Object.freeze(transport);
}

export function teamConnectionUrl(config: {
  url: string;
  publishableKey: string;
}) {
  const url = new URL(config.url);
  if (
    (url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["127.0.0.1", "localhost"].includes(url.hostname)
      )) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/" ||
    !config.publishableKey
  )
    throw new Error("Invalid team connection configuration.");
  return url;
}
