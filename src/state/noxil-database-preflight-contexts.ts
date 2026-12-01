import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { cloneEnvWithPlatformSemantics } from "../config/config-env-vars.js";
import { resolveStateDir } from "../config/state-dir.js";
import { withDatabaseEngineSelection } from "../infra/database-engine/context.js";
import type { DatabaseEngineSelection } from "../infra/database-engine/types.js";
import { preflightNoxilDatabaseSchemas } from "./noxil-database-preflight.js";
import type {
  IncompatibleNoxilDatabase,
  IndeterminateNoxilDatabase,
  NoxilDatabaseSchemaPreflight,
} from "./noxil-database-preflight.types.js";
import type { NoxilSchemaVersions } from "./noxil-schema-versions.js";

function canonicalDatabaseIdentity(database: { kind: "agent" | "state"; path: string }): string {
  let canonical: string;
  try {
    // Native traversal must see link/../file before lexical normalization.
    canonical = fs.realpathSync.native(database.path);
  } catch {
    canonical = path.resolve(database.path);
  }
  const comparable = process.platform === "win32" ? canonical.toLowerCase() : canonical;
  return `${database.kind}\0${comparable}`;
}

/** Inspect one checkpoint's context union without granting migration ownership. */
export async function preflightNoxilDatabaseSchemaContexts(options: {
  contexts: readonly {
    env: NodeJS.ProcessEnv;
    configuredAgentDatabaseCandidatePaths: readonly string[];
    databaseEngineSelection?: DatabaseEngineSelection;
  }[];
  supportedVersions: NoxilSchemaVersions;
  preserveSourceArtifacts: boolean;
}): Promise<NoxilDatabaseSchemaPreflight> {
  const groups: {
    env: NodeJS.ProcessEnv;
    configuredAgentDatabaseCandidatePaths: string[];
    databaseEngineSelection?: DatabaseEngineSelection;
  }[] = [];
  for (const context of options.contexts) {
    const stateDir = resolveStateDir(context.env);
    const previous = groups.at(-1);
    // Aliased roots can have different lexical imports boundaries. Adjacent
    // exact roots share discovery without reordering other profiles' refusals.
    if (
      previous?.env.NOXIL_STATE_DIR === stateDir &&
      isDeepStrictEqual(previous.databaseEngineSelection, context.databaseEngineSelection)
    ) {
      previous.configuredAgentDatabaseCandidatePaths.push(
        ...context.configuredAgentDatabaseCandidatePaths,
      );
    } else {
      const env = cloneEnvWithPlatformSemantics(context.env);
      env.NOXIL_STATE_DIR = stateDir;
      groups.push({
        env,
        databaseEngineSelection: context.databaseEngineSelection,
        configuredAgentDatabaseCandidatePaths: [...context.configuredAgentDatabaseCandidatePaths],
      });
    }
  }
  const incompatible = new Map<string, IncompatibleNoxilDatabase>();
  const indeterminate = new Map<string, IndeterminateNoxilDatabase>();
  for (const group of groups) {
    const inspect = () =>
      preflightNoxilDatabaseSchemas({
        env: group.env,
        supportedVersions: options.supportedVersions,
        preserveSourceArtifacts: options.preserveSourceArtifacts,
        configuredAgentDatabaseTargets: [],
        configuredAgentDatabaseCandidatePaths: [
          ...new Set(group.configuredAgentDatabaseCandidatePaths),
        ],
      });
    const result = await (group.databaseEngineSelection
      ? withDatabaseEngineSelection(group.databaseEngineSelection, inspect)
      : inspect());
    for (const database of result.incompatible) {
      const identity = canonicalDatabaseIdentity(database);
      incompatible.set(identity, incompatible.get(identity) ?? database);
      indeterminate.delete(identity);
    }
    for (const database of result.indeterminate) {
      const identity = canonicalDatabaseIdentity(database);
      if (!incompatible.has(identity) && !indeterminate.has(identity)) {
        indeterminate.set(identity, database);
      }
    }
  }
  return { incompatible: [...incompatible.values()], indeterminate: [...indeterminate.values()] };
}
