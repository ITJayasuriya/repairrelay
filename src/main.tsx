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
  void import("./team/TeamApp").then(async ({ startTeam }) =>
    root.render(await startTeam()),
  );
} else
  root.render(
    <React.StrictMode>
      <DemoApp />
    </React.StrictMode>,
  );
