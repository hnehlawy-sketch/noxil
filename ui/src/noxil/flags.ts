/**
 * Noxil UI feature flags. Each flag is a single switch, default stated in
 * place, overridable at build/dev time through the matching env var.
 *
 * NOXIL_LOBSTERDEX (default off): the retired lobster pet/collection feature.
 * The code stays in the tree but no lobster surface renders while the flag is
 * off: tab-icon picks fall back to the N mark, the appearance settings hide
 * the pet toggles and the lobsterdex link, and the avatar picker drops the
 * lobster sprites. Re-enable with NOXIL_LOBSTERDEX=1 once a product decision
 * lands (keep as a Noxil-critter feature or remove).
 */
declare global {
  // eslint-disable-next-line no-var
  var NOXIL_LOBSTERDEX: string | undefined;
}

export const NOXIL_LOBSTERDEX_ENABLED = globalThis.NOXIL_LOBSTERDEX === "1";
