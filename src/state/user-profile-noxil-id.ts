import { executeExistingNoxilStateRead } from "./noxil-state-db-readonly.js";
import type { NoxilStateDatabaseOptions } from "./noxil-state-db.js";
import type { NoxilIdUserProfiles } from "./user-profile-noxil-id.types.js";

export {
  ensureCanonicalUserProfileForNoxilIdIdentity,
  linkCanonicalNoxilIdUserProfile,
  unlinkCanonicalNoxilIdUserProfile,
} from "./user-profile-writes.js";

/** Personal, unmerged profiles without an OCID identity; selection never grants access. */
export async function readNoxilIdInviteProfiles(
  options: Pick<NoxilStateDatabaseOptions, "path" | "env"> = {},
): Promise<Array<{ id: string; displayName: string | null }>> {
  const reply = await executeExistingNoxilStateRead(
    options,
    { type: "userProfiles.noxilId.inviteCandidates", input: {} },
    { current: true },
  );
  return reply?.profiles ?? [];
}

/** Reads display metadata and canonical references only; callers retain all access decisions. */
export async function readNoxilIdUserProfiles(
  accountIds: readonly string[],
  options: Pick<NoxilStateDatabaseOptions, "path" | "env"> = {},
): Promise<NoxilIdUserProfiles> {
  if (!accountIds.length) {
    return {};
  }
  const reply = await executeExistingNoxilStateRead(
    options,
    { type: "userProfiles.noxilId.read", input: { accountIds: [...accountIds] } },
    { current: true },
  );
  return reply?.profiles ?? {};
}

/** The profile an OCID account is linked to, or null; attribution only, never access. */
export async function readNoxilIdLinkedProfile(
  accountId: string,
  options: Pick<NoxilStateDatabaseOptions, "path" | "env"> = {},
): Promise<{ profileId: string; updatedAt: number } | null> {
  const reply = await executeExistingNoxilStateRead(
    options,
    { type: "userProfiles.noxilId.linkedProfile", input: { accountId } },
    { current: true },
  );
  return reply?.profile ?? null;
}

/** The OCID accounts linked to a profile (several after a merge), oldest first. */
export async function readNoxilIdLinksOfProfile(
  profileId: string,
  options: Pick<NoxilStateDatabaseOptions, "path" | "env"> = {},
): Promise<Array<{ accountId: string; email: string | null }>> {
  const reply = await executeExistingNoxilStateRead(
    options,
    { type: "userProfiles.noxilId.linksOf", input: { profileId } },
    { current: true },
  );
  return reply?.links ?? [];
}
