import assert from "node:assert/strict";
import { expect, it } from "vitest";
import { findSourceImportBackedges } from "../../test/helpers/source-import-closure.js";
import {
  encodeNoxilStateWorkerError,
  hydrateNoxilStateWorkerError,
  retainNoxilStateWorkerErrorPayload,
} from "./noxil-state-worker-error.js";
import { SessionMetadataUnavailableError } from "./session-metadata-unavailable-error.js";

it("preserves canonical metadata unavailability and SQLite causes through cleanup", () => {
  const cause = Object.assign(new Error("synthetic SQLite read failure"), {
    code: "ERR_SQLITE_ERROR",
    errcode: 1,
  });
  const unavailable = new SessionMetadataUnavailableError("table-missing", { cause }, [
    "session_nodes",
  ]);
  const cleanup = new Error("synthetic database close failure");
  const payload = encodeNoxilStateWorkerError(
    new AggregateError([unavailable, cleanup], "read and close failed", { cause: cleanup }),
  );
  expect(payload).toBeDefined();
  const carrier = new Error("remote error");
  retainNoxilStateWorkerErrorPayload(carrier, structuredClone(payload));
  const decoded = hydrateNoxilStateWorkerError(carrier);
  assert(decoded instanceof AggregateError);
  const restored = decoded.errors[0];
  expect(restored).toBeInstanceOf(SessionMetadataUnavailableError);
  expect(restored).toMatchObject({
    reason: "table-missing",
    missingTables: ["session_nodes"],
    cause: { message: cause.message, code: "ERR_SQLITE_ERROR", errcode: 1 },
  });
  expect(decoded.errors[1]).toBe(decoded.cause);
  expect(decoded.cause).toMatchObject({ message: cleanup.message });
});

it("keeps shared error transport independent of lease and agent schema classification", () => {
  expect(
    findSourceImportBackedges("src/state/noxil-state-worker-error.ts", [
      "src/shared/state-lease-loss.ts",
      "src/state/noxil-agent-db-read-error.ts",
      "src/state/noxil-agent-schema.ts",
      "src/state/noxil-agent-db-schema-compatibility.ts",
    ]),
  ).toEqual([]);
});
