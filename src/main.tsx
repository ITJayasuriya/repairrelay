import React from "react";
import { createRoot } from "react-dom/client";
import { DemoApp } from "./demo/DemoApp";
import "./style.css";
const root = createRoot(document.getElementById("root")!);
if (
  location.pathname === "/events" ||
  location.pathname.startsWith("/events/") ||
  location.pathname === "/auth/callback"
) {
  root.render(<p role="status">Opening team connection…</p>);
  void import("./team/TeamApp")
    .then(async ({ startTeam }) => root.render(await startTeam()))
    .catch(() => {
      if (location.pathname === "/auth/callback")
        history.replaceState(null, "", "/events");
      root.render(
        <main>
          <h1>Team connection unavailable</h1>
          <p role="alert">
            Team screens could not load. Existing device work is retained.
            Reconnect and reload to try again.
          </p>
          <a href="/demo">Open the local demo</a>
        </main>,
      );
    });
} else
  root.render(
    <React.StrictMode>
      <DemoApp />
    </React.StrictMode>,
  );
