// The enabled feature's mounted lifetime. Noxil ID dialogs open only while it runs
// and close when it ends, so turning the Labs switch off retires them.
let current: AbortController | undefined;

/** Starts the lifetime when the enabled feature mounts; the returned function ends it. */
export function startNoxilIdFeatureLifetime(): () => void {
  const lifetime = new AbortController();
  current = lifetime;
  return () => {
    lifetime.abort();
    if (current === lifetime) {
      current = undefined;
    }
  };
}

/** The running lifetime's signal; an aborted one while the feature is off. */
export function noxilIdFeatureSignal(): AbortSignal {
  return current?.signal ?? AbortSignal.abort();
}
