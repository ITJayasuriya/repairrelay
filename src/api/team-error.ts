export class TeamRequestError extends Error {
  constructor(
    public readonly reason:
      | "authentication"
      | "permission"
      | "unavailable"
      | "rejected"
      | "update_required",
  ) {
    super(
      reason === "update_required"
        ? "This app and team data use incompatible versions. Work is retained. Download a recovery record through Review sign out, then check Device storage and offline app for updates. If this continues, ask your organiser to update the team service. Do not clear browser storage."
        : `Team request: ${reason}. Pending work is retained.`,
    );
  }
}
