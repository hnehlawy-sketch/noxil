import { isDeepStrictEqual } from "node:util";
import { isRecord } from "@noxil/normalization-core/record-coerce";
import {
  isNoxilDeliveryMirrorAssistantMessage,
  NOXIL_TRANSCRIPT_ARTIFACT_API,
} from "../../shared/transcript-only-noxil-assistant.js";

export function messagesMatchForIdempotentReplay(stored: unknown, candidate: unknown): boolean {
  const storedDelivery = isRecord(stored) ? stored.noxilDelivery : undefined;
  // Shipped core and SDK mirrors did not retain URLs. Compare their original representation
  // without rewriting accepted bytes; an explicit mediaUrls field stays strict.
  const legacyMediaMirror =
    isRecord(stored) &&
    isNoxilDeliveryMirrorAssistantMessage(stored) &&
    (stored.api === NOXIL_TRANSCRIPT_ARTIFACT_API || stored.api === "openai-responses") &&
    (storedDelivery === undefined ||
      (isRecord(storedDelivery) && !Object.hasOwn(storedDelivery, "mediaUrls")));
  const serializedShape = (message: unknown, projectLegacyMedia = false): unknown => {
    if (!isRecord(message)) {
      return message;
    }
    const { timestamp: _timestamp, ...stable } = message;
    if (
      projectLegacyMedia &&
      isRecord(stable.noxilDelivery) &&
      Array.isArray(stable.noxilDelivery.mediaUrls) &&
      stable.noxilDelivery.mediaUrls.every((url) => typeof url === "string")
    ) {
      const { mediaUrls: _mediaUrls, ...delivery } = stable.noxilDelivery;
      if (storedDelivery === undefined && Object.keys(delivery).length === 0) {
        delete stable.noxilDelivery;
      } else {
        stable.noxilDelivery = delivery;
      }
    }
    const serialized = JSON.stringify(stable);
    return serialized === undefined ? undefined : JSON.parse(serialized);
  };
  return isDeepStrictEqual(serializedShape(stored), serializedShape(candidate, legacyMediaMirror));
}
