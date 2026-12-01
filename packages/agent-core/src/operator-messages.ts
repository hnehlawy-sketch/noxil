import { asOptionalRecord } from "@noxil/normalization-core/record-coerce";

export const SYSTEM_UPDATE_MESSAGE_CUSTOM_TYPE = "noxil.system-update";

/** Rebuilding the system prefix retires earlier prompt overrides, not runtime facts. */
export function isSystemPromptUpdateBoundary(value: unknown): boolean {
  const entry = asOptionalRecord(value);
  return (
    entry?.type === "reset" ||
    entry?.type === "compaction" ||
    (entry?.type === "custom" &&
      entry.customType === "noxil.system-prompt" &&
      asOptionalRecord(entry.data)?.restart === true)
  );
}

/** The same kind survives raw messages, transcript entries, and bounded navigation. */
export function getNoxilSystemUpdateKind(value: unknown) {
  const entry = asOptionalRecord(value);
  const message = entry?.type === "message" ? asOptionalRecord(entry.message) : entry;
  if (
    !message ||
    (message.role !== "custom" && message.type !== "custom_message") ||
    message.customType !== SYSTEM_UPDATE_MESSAGE_CUSTOM_TYPE
  ) {
    return undefined;
  }
  const kind = asOptionalRecord(message.details)?.kind;
  return kind === "prompt-update" || kind === "runtime-context" ? kind : undefined;
}

export function isNoxilSystemUpdateMessage(message: {
  role: string;
  customType?: string;
}): boolean {
  return message.role === "custom" && message.customType === SYSTEM_UPDATE_MESSAGE_CUSTOM_TYPE;
}

/** Order only a newly admitted batch; previously sent operator positions are immutable. */
export function orderSystemUpdateMessages<T extends { role: string; customType?: string }>(
  messages: T[],
): T[] {
  if (!messages.some(isNoxilSystemUpdateMessage)) {
    return messages;
  }
  return [
    ...messages.filter((message) => !isNoxilSystemUpdateMessage(message)),
    ...messages.filter(isNoxilSystemUpdateMessage),
  ];
}
