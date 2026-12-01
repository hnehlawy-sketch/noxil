import type { NoxilConfigWithLegacyRoster } from "../config/legacy.roster.js";
import type { NoxilConfig } from "../config/types.noxil.js";
import type { PreparedLegacySessionSurfaces } from "../plugins/legacy-session-surfaces.types.js";
import type { PreparedAgentDatabaseMigrationDiscovery } from "./state-migrations.media-persistence-targets.js";
import type {
  LegacyStateMigrationInvocationPurpose,
  LegacyStateMigrationStepReceipt,
  MigrationLogger,
} from "./state-migrations.types.js";

export type AutoMigrateLegacyStateParams = {
  cfg: NoxilConfigWithLegacyRoster;
  sourceConfigBeforeMigrations?: NoxilConfigWithLegacyRoster;
  invocationPurpose?: LegacyStateMigrationInvocationPurpose;
  integrityCheck?: "quick" | "full";
  reuseCleanCloseIntegrity?: boolean;
  inspectedSessionEntryPaths?: readonly string[];
  agentDatabaseMigrationDiscovery?: PreparedAgentDatabaseMigrationDiscovery;
  pluginDoctorConfig?: NoxilConfig;
  /** Include inputs captured by the config snapshot that produced cfg. */
  configIncludedPaths?: readonly string[];
  env?: NodeJS.ProcessEnv;
  homedir?: () => string;
  log?: MigrationLogger;
  now?: () => number;
  doctorOnlyStateMigrations?: boolean;
  legacySessionSurfaces?: PreparedLegacySessionSurfaces;
  onStepReceipt?: (receipt: LegacyStateMigrationStepReceipt) => void;
  beforeWorkspaceStateMigration?: (config: NoxilConfig) => Promise<void>;
};
