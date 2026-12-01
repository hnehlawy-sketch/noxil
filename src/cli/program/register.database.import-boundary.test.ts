import { expect, it } from "vitest";
import { findSourceImportBackedges } from "../../../test/helpers/source-import-closure.js";

it("keeps database registration independent of schema and ownership operation runtimes", () => {
  expect(
    findSourceImportBackedges("src/cli/program/register.database.ts", [
      "src/state/noxil-agent-schema-inspection.ts",
      "src/state/noxil-database-preflight.ts",
      "src/state/noxil-state-db-maintenance.ts",
      "src/state/noxil-state-ownership-operations.ts",
      "src/state/noxil-state-ownership.ts",
    ]),
  ).toEqual([]);
});
