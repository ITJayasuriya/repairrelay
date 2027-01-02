# Contributing

Read docs/IMPLEMENTATION.md and open an issue describing the user problem before a major change. Fork, use a short-lived branch, install with npm ci, and run check, test, build and browser tests. Add tests for behavior changes, screenshots for UI changes and migration notes for breaking contracts. Use fictitious data. AI-assisted work must be understood and verified by its contributor. Maintainer acknowledgment target: seven days.

Changes to static caching or update lifecycle also require `npm run test:pwa`
(`npm run test:pwa:local` on this Mac). See [offline app](docs/offline-app.md) for
production fixture setup, expected failure recovery and waiting-update behavior.
