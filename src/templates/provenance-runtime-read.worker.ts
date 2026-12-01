import { assertNoxilStateDatabaseOwner } from "../state/noxil-state-db-maintenance.js";
import {
  withExistingNoxilStateDatabaseArtifactPreservingReadOnly,
  withExistingNoxilStateDatabaseReadOnly,
} from "../state/noxil-state-db-readonly.js";
import type { WorkerOperationContext } from "../state/worker-operation-registry.js";
import { readTemplateInstallSchemaVersionRows } from "./provenance-runtime-read.kernel.js";

export const templateInstallSchemaOperations = {
  "templates.install-schema-versions": (
    input: { artifactPreservingReadOnly: boolean },
    context: WorkerOperationContext,
  ) => {
    const read = input.artifactPreservingReadOnly
      ? withExistingNoxilStateDatabaseArtifactPreservingReadOnly
      : withExistingNoxilStateDatabaseReadOnly;
    return read(({ db, path: pathname }) => {
      assertNoxilStateDatabaseOwner(db, { pathname });
      return readTemplateInstallSchemaVersionRows(db);
    }, context.stateOptions());
  },
};
