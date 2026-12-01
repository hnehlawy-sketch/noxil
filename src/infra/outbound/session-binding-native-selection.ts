import type { NoxilStateWorkerContext } from "../../state/noxil-state-worker-context.types.js";
import type { ConversationRef, SessionBindingRecord } from "./session-binding.types.js";

/** Private core capability; kept outside the public adapter contract and SDK. */
export const nativeSessionBindingSelection = Symbol.for("noxil.sessionBinding.nativeSelection");

/** Core-owned SQLite adapters enumerate through their original worker; SDK adapters keep their contract. */
export const nativeSessionBindingListBySessions = Symbol.for(
  "noxil.sessionBinding.nativeListBySessions",
);

/** The core adapter supplies its normalized store keys; the shared owner performs the one native selection. */
export const nativeSessionBindingInspection = Symbol.for(
  "noxil.sessionBinding.nativeInspection",
);

export type NativeSessionBindingReads = {
  [nativeSessionBindingSelection]?: (
    refs: readonly ConversationRef[],
  ) => Promise<ReadonlyArray<SessionBindingRecord | null>>;
  [nativeSessionBindingListBySessions]?: (
    targetSessionKeys: readonly string[],
    context: NoxilStateWorkerContext,
  ) => Promise<SessionBindingRecord[][]>;
  [nativeSessionBindingInspection]?: {
    capture(ref: ConversationRef): ConversationRef | null;
    assertCurrent(): void;
  };
};

/** Native mutation precondition; external adapter and released SDK shapes remain unchanged. */
export const expectedCurrentSessionBinding = Symbol.for("noxil.sessionBinding.expectedCurrent");
export type CurrentSessionBindingExpectation = {
  [expectedCurrentSessionBinding]?: SessionBindingRecord | null;
};
