// The claw's Noxil ID owner account (Discovery's owner_account_id, an Noxil ID `sub`).
// Owner-device approval requires the new browser to be signed in to that account, so every
// owner device is that account's person. When the account is linked to a profile (Settings →
// Profile → Identity), owner devices are attributed to that profile instead of the shared
// owner. Attribution only: owner authority still comes from the device certificate.
// The Noxil ID service publishes the resolver while it runs.

let resolver: (() => string | undefined) | undefined;

/** Publishes or clears the owner-account resolver (the Noxil ID service does this). */
export function setNoxilIdOwnerAccountResolver(next: (() => string | undefined) | undefined) {
  resolver = next;
}

/** The claw's Noxil ID owner account, while Noxil ID runs and the claw is linked. */
export function resolveNoxilIdOwnerAccount(): string | undefined {
  return resolver?.();
}

/** The profile owner devices are attributed to, or null for the shared owner. */
export async function resolveNoxilIdOwnerProfile(): Promise<{
  profileId: string;
  updatedAt: number;
} | null> {
  const accountId = resolveNoxilIdOwnerAccount();
  if (!accountId) {
    return null;
  }
  const { readNoxilIdLinkedProfile } = await import("../../state/user-profile-noxil-id.js");
  return await readNoxilIdLinkedProfile(accountId);
}
