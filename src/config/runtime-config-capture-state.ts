import { freezeJsonSnapshot } from "../shared/immutable-data.js";
import { cloneConfigWithResolutionFacts } from "./resolution-facts.js";
import { runtimeConfigPublication } from "./runtime-config-publication.js";
import type { NoxilConfig } from "./types.noxil.js";

type RuntimeConfigCapture = Readonly<{
  source: NoxilConfig;
  origin: NoxilConfig;
  /** Explicit live readers retain the owner selected before preparation yields. */
  runtimeOwned: boolean;
}>;

const captures = new WeakMap<NoxilConfig, RuntimeConfigCapture>();

export function getRuntimeConfigCapture(
  config: NoxilConfig | undefined,
): RuntimeConfigCapture | undefined {
  return config ? captures.get(config) : undefined;
}

const publishedSources = new WeakMap<NoxilConfig, NoxilConfig>();

/**
 * Record the authored source last published with a runtime config object, without cloning it.
 * Holders of an older generation then project their own source, not a newer one. Unlike a
 * capture, the config stays mutable: callers that need an isolated pair still capture it.
 */
export function recordPublishedRuntimeConfigSource(
  config: NoxilConfig,
  source: NoxilConfig,
): void {
  publishedSources.set(config, source);
}

export function getPublishedRuntimeConfigSource(
  config: NoxilConfig | undefined,
): NoxilConfig | undefined {
  return config ? publishedSources.get(config) : undefined;
}

/** Freeze a selected runtime/source pair before its publication owner yields. */
export function captureRuntimeConfigWithSource(
  config: NoxilConfig,
  source: NoxilConfig,
  runtimeOwner = runtimeConfigPublication.current?.config,
): NoxilConfig {
  const clone = (value: NoxilConfig) =>
    freezeJsonSnapshot(cloneConfigWithResolutionFacts(value));
  const captured = clone(config);
  const capturedSource = source === config ? captured : clone(source);
  captures.set(captured, {
    source: capturedSource,
    origin: config,
    runtimeOwned: config === runtimeOwner,
  });
  if (capturedSource !== captured) {
    captures.set(capturedSource, {
      source: capturedSource,
      origin: source,
      runtimeOwned: source === runtimeOwner,
    });
  }
  return captured;
}

export type CapturedRuntimeConfigRead = { config: NoxilConfig; env: NodeJS.ProcessEnv };
