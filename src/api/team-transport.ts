import { z } from "zod";
import type { TeamTransport } from "../sync/team-sync";

export class TeamRequestError extends Error {
  constructor(
    public readonly reason:
      "authentication" | "permission" | "unavailable" | "rejected",
  ) {
    super(`Team request: ${reason}. Pending work is retained.`);
  }
}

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
  const transport: TeamTransport & {
    bootstrap: (eventId: string) => Promise<unknown>;
  } = {
    accountId: user.id,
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
