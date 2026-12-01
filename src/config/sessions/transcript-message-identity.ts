import { asOptionalRecord } from "@noxil/normalization-core/record-coerce";
import { normalizeNullableString } from "@noxil/normalization-core/string-coerce";

export function readMessageIdempotencyKey(message: unknown): string | null {
  return normalizeNullableString(asOptionalRecord(message)?.idempotencyKey);
}
