import path from "node:path";
import { afterEach, expect, it } from "vitest";
import { useAutoCleanupTempDirTracker } from "../../test/helpers/temp-dir.js";
import { openNodeSqliteDatabase } from "../infra/node-sqlite.js";
import { closeNoxilStateDatabaseAsync } from "./noxil-state-db-cache.js";
import {
  closeRetainedNoxilStateReadConnections,
  withNoxilStateReadOnlyLocation,
} from "./noxil-state-db-read-connection.js";
import type { NoxilStateReadOnlyDatabase } from "./noxil-state-read.types.js";

const tempDirs = useAutoCleanupTempDirTracker((cleanup) =>
  afterEach(async () => {
    closeRetainedNoxilStateReadConnections();
    await closeNoxilStateDatabaseAsync();
    cleanup();
  }),
);

function fixture() {
  const root = tempDirs.make("noxil-nested-state-reader-");
  const pathname = path.join(root, "state.sqlite");
  const seed = openNodeSqliteDatabase(pathname);
  seed.exec("CREATE TABLE sample (value INTEGER); INSERT INTO sample VALUES (1)");
  seed.close();
  const read = <T>(operation: (database: NoxilStateReadOnlyDatabase) => T) =>
    withNoxilStateReadOnlyLocation(
      operation,
      pathname,
      pathname,
      undefined,
      undefined,
      undefined,
      true,
    );
  const value = () => read(({ db }) => db.prepare("SELECT value FROM sample").get()?.value);
  return { read, value };
}

it("settles nested readers without closing the caller's retained handle", () => {
  const { read, value } = fixture();
  const operation = ({ db }: NoxilStateReadOnlyDatabase) => {
    const nestedReaders: NoxilStateReadOnlyDatabase["db"][] = [];
    expect(
      read(({ db: nested }) => {
        nestedReaders.push(nested);
        return nested.prepare("SELECT value FROM sample").get()?.value;
      }),
    ).toBe(1);
    expect(() =>
      read(({ db: nested }) => {
        nestedReaders.push(nested);
        throw new Error("nested read failed");
      }),
    ).toThrow("nested read failed");
    expect(db.prepare("SELECT value FROM sample").get()?.value).toBe(1);
    expect(nestedReaders.map((nested) => nested.isOpen)).toEqual([false, false]);
  };
  read(operation);
  expect(value()).toBe(1);
});
