import { execFileSync } from "node:child_process";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { offlineShell } from "./scripts/offline-shell.ts";
export default defineConfig({
  plugins: [react(), offlineShell()],
  define: {
    __APP_REVISION__: JSON.stringify(
      execFileSync("git", ["rev-parse", "--short", "HEAD"], {
        encoding: "utf8",
      }).trim(),
    ),
  },
});
