import type { NoxilConfig } from "./types.noxil.js";

/** The runtime config owner publishes identity facts before notifying consumers. */
export const runtimeConfigPublication: {
  current?: { config: NoxilConfig; revision: object };
} = {};
