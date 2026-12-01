import { resolveGlobalSingleton } from "noxil/plugin-sdk/global-singleton";
import { KeyedAsyncQueue } from "noxil/plugin-sdk/keyed-async-queue";

// Dist and source copies share physical clients, so their lifecycle queues must
// share ownership too. Settled entries drain naturally; never clear active tails.
const nativeThreadOwners = resolveGlobalSingleton(
  Symbol.for("noxil.codexNativeThreadOwners"),
  () => new KeyedAsyncQueue(),
);

function mutationQueue(namespace: "thread" | "conversation") {
  return async <T>(id: string, run: () => Promise<T>): Promise<T> =>
    await nativeThreadOwners.enqueue(`${namespace}:${id}`, run);
}

/** Serialize Noxil-owned lifecycle changes, not native-internal thread controllers. */
export const withCodexAppServerThreadMutation = mutationQueue("thread");

/** Serializes bound turns and retirement so detach cannot unsubscribe an active turn. */
export const withCodexConversationThreadActivity = mutationQueue("conversation");
