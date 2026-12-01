import { StartupMaintenanceRequiredError } from "../infra/startup-maintenance-required.js";

export class NoxilAgentDatabaseMediaMigrationRequiredError extends StartupMaintenanceRequiredError {
  constructor(
    readonly pathname: string,
    readonly schemaVersion: number,
  ) {
    super(
      "agent-media",
      `Noxil agent database ${pathname} uses schema version ${schemaVersion}; run noxil doctor --fix to migrate persisted media before using it.`,
    );
    this.name = "NoxilAgentDatabaseMediaMigrationRequiredError";
  }
}
