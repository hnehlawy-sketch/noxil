import { registerSecretValueForRedaction } from "../logging/secret-redaction-registry.js";
import { publishSecretStoreChange } from "../secrets/store/secret-store-changes.js";
import {
  deleteHiddenGitHubSecretInDatabase,
  readHiddenGitHubSecretInDatabase,
} from "../secrets/store/secret-store-hidden-github.kernel.js";
import { withExistingNoxilStateDatabaseReadOnly } from "../state/noxil-state-db-readonly.js";
import { runNoxilStateWriteTransaction } from "../state/noxil-state-db.js";
import { resolveNoxilStateSqlitePath } from "../state/noxil-state-db.paths.js";
import {
  githubDeviceRecordName,
  githubOAuthRecordName,
  parseGitHubDeviceAuthorizationRecord,
} from "./github-oauth-records.js";

/** Retained only for the deprecated synchronous Gateway Plugin SDK service. */
export function readGitHubDeviceAuthorizationRecordNative(requestId: string) {
  const name = githubDeviceRecordName(requestId);
  const raw = withExistingNoxilStateDatabaseReadOnly(({ db }) =>
    readHiddenGitHubSecretInDatabase(db, name, Date.now()),
  );
  if (raw !== undefined) {
    registerSecretValueForRedaction(raw);
  }
  return parseGitHubDeviceAuthorizationRecord(raw, requestId);
}

function remove(name: string) {
  try {
    runNoxilStateWriteTransaction(
      ({ db }) => deleteHiddenGitHubSecretInDatabase(db, name),
      undefined,
      { operationLabel: "secrets.store.delete-hidden-github" },
    );
  } finally {
    publishSecretStoreChange(resolveNoxilStateSqlitePath(), [name]);
  }
}

/** Retained only for the deprecated synchronous Gateway Plugin SDK service. */
export function deleteGitHubDeviceAuthorizationRecordNative(requestId: string): void {
  remove(githubDeviceRecordName(requestId));
}

/** Retained only for the deprecated synchronous Gateway Plugin SDK service. */
export function deleteGitHubOAuthRecordNative(profileId: string): void {
  remove(githubOAuthRecordName(profileId));
}
