import { expect, test } from "@playwright/test";

test("PKCE login stores a verifier; rejected callback is scrubbed without authenticating", async ({
  page,
}) => {
  await page.goto("/demo");
  const result = await page.evaluate(async () => {
    history.replaceState(
      null,
      "",
      "/auth/callback?error=access_denied&error_description=private#secret",
    );
    const url = "/src/api/team-auth.ts";
    const { createTeamAuth }: typeof import("../src/api/team-auth") =
      await import(url);
    const owner = createTeamAuth({
      url: "https://example.supabase.co",
      publishableKey: "public-test",
    });
    try {
      const login = new URL(await owner.beginGoogleLogin());
      let rejected = false;
      try {
        await owner.completeCallback();
      } catch {
        rejected = true;
      }
      return {
        rejected,
        href: location.href,
        provider: login.searchParams.get("provider"),
        challenge: login.searchParams.get("code_challenge"),
        method: login.searchParams.get("code_challenge_method"),
        redirect: login.searchParams.get("redirect_to"),
        verifierStored: Object.keys(localStorage).some((key) =>
          key.includes("code-verifier"),
        ),
      };
    } finally {
      owner.dispose();
    }
  });
  expect(result).toMatchObject({
    rejected: true,
    provider: "google",
    method: "s256",
    verifierStored: true,
  });
  expect(result.challenge).toBeTruthy();
  expect(result.href).toBe("http://127.0.0.1:4173/auth/callback");
  expect(result.redirect).toBe("http://127.0.0.1:4173/auth/callback");
});

test("callback code exchange uses PKCE and sanitized URL even on Auth rejection", async ({
  page,
}) => {
  let exchanges = 0;
  await page.route(
    "https://example.supabase.co/auth/v1/token**",
    async (route) => {
      exchanges++;
      expect(route.request().postDataJSON()).toMatchObject({
        auth_code: "synthetic-code",
      });
      expect(route.request().postDataJSON().code_verifier).toBeTruthy();
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({
          error: "invalid_grant",
          error_description: "Private server payload",
        }),
      });
    },
  );
  await page.goto("/demo");
  const result = await page.evaluate(async () => {
    history.replaceState(null, "", "/auth/callback?code=synthetic-code");
    const url = "/src/api/team-auth.ts";
    const { createTeamAuth }: typeof import("../src/api/team-auth") =
      await import(url);
    const owner = createTeamAuth({
      url: "https://example.supabase.co",
      publishableKey: "public-test",
    });
    try {
      await owner.beginGoogleLogin();
      try {
        await owner.completeCallback();
      } catch (error) {
        return {
          message: error instanceof Error ? error.message : "unknown",
          path: location.pathname + location.search + location.hash,
        };
      }
    } finally {
      owner.dispose();
    }
  });
  expect(exchanges).toBe(1);
  expect(result).toEqual({
    message: "Team request: authentication. Pending work is retained.",
    path: "/auth/callback",
  });
});
