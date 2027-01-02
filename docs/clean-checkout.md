# Clean checkout verification

28 December 2026, application revision
`893028a04747e35e5d7b51755bbb6d1ba2b78c54`.
[Machine-readable evidence](evidence/clean-checkout-2026-12-28.json).

A detached worktree inside this repository started with no node_modules or ignored
.env configuration. `npm ci` installed342packages from the committed lockfile in7s
and reported zero vulnerabilities. This did not reuse the original node_modules;
normal npm download cache and existing Playwright browser binaries were available.
The existing disposable local Supabase stack was used, never the hosted project.

Environment: Apple M1/16GiB, macOS27.0.1 arm64, Node24.21.0. Browser tests used
Chromium/WebKit; local Firefox's documented startup problem remains unverified.
Localhost browser/Docker/registry execution required the environment's authorised
sandbox access. No credential file was copied into the checkout.

Commands run from the detached checkout, all passing:

```sh
npm ci
npm run check
npm test
npm run build
npm run test:e2e:local
npm run test:pwa:local
npm run test:db
npm run test:db:browser
```

Results:64unit tests,114product browser cases(41.9s),12productionPWA cases(25.3s),
SQL/RLS assertions plus six concurrency groups, and32real localDBbrowser groups.
The checkout remained clean afterwards. Application/scripts/lockfile/configuration
are unchanged in the subsequent evidence-only audit commit. Generated output is
not a source change or a deployment.

For a new contributor, use Node24 from .nvmrc and install browser binaries:

```sh
npx playwright install chromium firefox webkit
```

The independent demo needs no service credentials. For database tests, install
Docker and start this project's disposable Supabase with `npx supabase start`;
follow the existing local-only instructions in testing.md. Do not reset the
hosted database. This run verifies source/dependency independence against an
already running local stack; fresh-machine Docker provisioning and a fresh
migration database are separate remaining release checks.

The clean install emitted install-script allowlist warnings for existing pinned
esbuild/fsevents/workerd packages; check/build/tests still passed. No script policy
was changed and clean-checkout Wrangler deployment was not exercised. Current-head
Linux CI/Firefox, hosted migration/OAuth, physical devices, human assistive
technology and actual release rollback remain unverified. See the weekly audit;
this evidence does not establish full v1 completion.
