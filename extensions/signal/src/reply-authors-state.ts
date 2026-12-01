import type { MediaPlaceholderTextFact } from "noxil/plugin-sdk/channel-inbound";
type SignalReplyContextRecordBase = {
  accountId: string;
  conversationKey: string;
  replyToId: string;
  sourceTimestamp: number;
  registeredAt: number;
};

export type SignalReplyContextRecord = SignalReplyContextRecordBase &
  (
    | {
        kind: "resolved";
        author: string;
        body?: string;
        media?: MediaPlaceholderTextFact[];
        sentByNoxil?: true;
      }
    | { kind: "ambiguous" }
  );

export const signalReplyAuthorState = {
  memoryReplyContexts: new Map<
    string,
    SignalReplyContextRecord & {
      expiresAt: number;
    }
  >(),
};
