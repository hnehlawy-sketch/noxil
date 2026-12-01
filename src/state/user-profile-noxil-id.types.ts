// Dotted providers cannot collide with Tailscale's email-ish, non-domain provider suffixes.
export const noxilIdProfileProvider = "noxil.id";

/** Authenticated OCID account key plus optional, non-authorizing display metadata. */
export type NoxilIdUserProfileInput = {
  accountId: string;
  name?: string | null;
  email?: string | null;
};

/** Canonical profile references and presentation fields; never membership or role proof. */
export type NoxilIdUserProfiles = Record<
  string,
  { id: string; displayName: string | null; email: string | null }
>;

/** Provider-scoped display data, not a verified-email or authorization binding. */
export type NoxilIdProfileDisplayMetadata = {
  kind: "noxil-id-display";
  email: string | null;
};
