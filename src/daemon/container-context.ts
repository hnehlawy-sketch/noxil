import { normalizeOptionalString } from "@noxil/normalization-core/string-coerce";

export function resolveDaemonContainerContext(
  env: Record<string, string | undefined> = process.env,
): string | null {
  return (
    normalizeOptionalString(env.NOXIL_CONTAINER_HINT) ||
    normalizeOptionalString(env.NOXIL_CONTAINER) ||
    null
  );
}
