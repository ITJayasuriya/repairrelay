import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Plugin } from "vite";

// Only the build output is eligible: no runtime response can enter this cache.
export function offlineShell(): Plugin {
  return {
    name: "repairrelay-offline-shell",
    apply: "build",
    enforce: "post",
    generateBundle(_, bundle) {
      const assets = Object.keys(bundle).filter(
        (name) => name === "index.html" || /^assets\/.*\.(js|css)$/.test(name),
      );
      const template = readFileSync(
        new URL("../src/pwa/service-worker.js", import.meta.url),
        "utf8",
      );
      const hash = createHash("sha256").update(template);
      const publicAssets = ["manifest.webmanifest", "ticket.svg"];
      for (const name of publicAssets)
        hash.update(
          readFileSync(new URL(`../public/${name}`, import.meta.url)),
        );

      for (const name of assets.sort()) {
        const file = bundle[name]!;
        hash.update(name);
        hash.update(file.type === "chunk" ? file.code : file.source);
      }
      const source = template
        .replace(
          '"__SHELL_CACHE__"',
          JSON.stringify(`repairrelay-shell-${hash.digest("hex")}`),
        )
        .replace(
          '"__SHELL_ASSETS__"',
          JSON.stringify(
            [...assets, ...publicAssets].map((name) => `/${name}`),
          ),
        );
      this.emitFile({ type: "asset", fileName: "sw.js", source });
    },
  };
}
