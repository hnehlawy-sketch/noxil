// Mirrors the engines.start settings table in docs/noxil-api.md section 15 (src/noxil/engines/settings.ts).
// Every key is optional on the wire: omitted = engine default. No other keys may be sent.
export type Field =
  | { key: string; group: Group; kind: "slider"; min: number; max: number; step: number; def: number; int?: boolean }
  | { key: string; group: Group; kind: "select"; options: readonly (readonly [string | number, string])[]; def: string | number }
  | { key: string; group: Group; kind: "switch"; def: boolean };
export type Group = "memory" | "sampling" | "mirostat" | "context" | "performance";

const num = (n: number) => [n, String(n)] as const;
const stops = (list: number[]) => list.map(num);

export const FIELDS: readonly Field[] = [
  { key: "contextSize", group: "context", kind: "select", def: 4096, options: stops([512, 1024, 2048, 4096, 8192, 16384, 32768, 65536, 131072, 262144]) },
  { key: "maxPredict", group: "context", kind: "select", def: -1, options: [[-1, "unlimited"], ...stops([256, 512, 1024, 2048, 4096, 8192, 32768])] },
  { key: "ropeScaling", group: "context", kind: "select", def: "none", options: [["none", "none"], ["linear", "linear"], ["yarn", "yarn"]] },
  { key: "ropeFreqBase", group: "context", kind: "slider", min: 0, max: 10000000, step: 1000, def: 0, int: false },
  { key: "ropeFreqScale", group: "context", kind: "slider", min: 0, max: 100, step: 0.05, def: 0 },
  { key: "ctxShift", group: "context", kind: "switch", def: true },

  { key: "gpuLayers", group: "memory", kind: "select", def: 0, options: [[0, "0 (CPU only)"], ...stops([8, 16, 24, 32, 48, 64, 96]), [999, "999 (all)"]] },
  { key: "mainGpu", group: "memory", kind: "select", def: 0, options: stops([0, 1, 2, 3, 4, 5, 6, 7]) },
  { key: "cacheTypeK", group: "memory", kind: "select", def: "f16", options: ["f32", "f16", "bf16", "q8_0", "q4_0", "q4_1", "iq4_nl", "q5_0", "q5_1"].map((v) => [v, v] as const) },
  { key: "cacheTypeV", group: "memory", kind: "select", def: "f16", options: ["f32", "f16", "bf16", "q8_0", "q4_0", "q4_1", "iq4_nl", "q5_0", "q5_1"].map((v) => [v, v] as const) },
  { key: "flashAttention", group: "memory", kind: "switch", def: false },
  { key: "noMmap", group: "memory", kind: "switch", def: false },
  { key: "mlock", group: "memory", kind: "switch", def: false },

  { key: "threads", group: "performance", kind: "slider", min: 1, max: 64, step: 1, def: 4, int: true },
  { key: "threadsBatch", group: "performance", kind: "slider", min: 1, max: 64, step: 1, def: 4, int: true },
  { key: "batchSize", group: "performance", kind: "select", def: 2048, options: stops([32, 64, 128, 256, 512, 1024, 2048, 4096, 8192]) },
  { key: "ubatchSize", group: "performance", kind: "select", def: 512, options: stops([32, 64, 128, 256, 512, 1024, 2048, 4096]) },
  { key: "parallelSlots", group: "performance", kind: "slider", min: 1, max: 16, step: 1, def: 1, int: true },
  { key: "contBatching", group: "performance", kind: "switch", def: true },

  { key: "temperature", group: "sampling", kind: "slider", min: 0, max: 5, step: 0.05, def: 0.8 },
  { key: "topP", group: "sampling", kind: "slider", min: 0, max: 1, step: 0.01, def: 0.95 },
  { key: "topK", group: "sampling", kind: "slider", min: -1, max: 1000, step: 1, def: 40, int: true },
  { key: "minP", group: "sampling", kind: "slider", min: 0, max: 1, step: 0.01, def: 0.05 },
  { key: "typicalP", group: "sampling", kind: "slider", min: 0, max: 1, step: 0.01, def: 1 },
  { key: "repeatPenalty", group: "sampling", kind: "slider", min: 0, max: 3, step: 0.01, def: 1 },
  { key: "repeatLastN", group: "sampling", kind: "slider", min: -1, max: 4096, step: 1, def: 64, int: true },
  { key: "presencePenalty", group: "sampling", kind: "slider", min: -2, max: 2, step: 0.05, def: 0 },
  { key: "frequencyPenalty", group: "sampling", kind: "slider", min: -2, max: 2, step: 0.05, def: 0 },
  { key: "seed", group: "sampling", kind: "select", def: -1, options: [[-1, "random"], ...stops([0, 1, 7, 42, 1234, 2024])] },

  { key: "mirostat", group: "mirostat", kind: "select", def: 0, options: [[0, "off"], [1, "1"], [2, "2"]] },
  { key: "mirostatTau", group: "mirostat", kind: "slider", min: 0, max: 10, step: 0.1, def: 5 },
  { key: "mirostatEta", group: "mirostat", kind: "slider", min: 0, max: 1, step: 0.01, def: 0.1 },
];
// tensorSplit (free text, e.g. "3,1") is intentionally not exposed: no typed config.
export const GROUPS: readonly Group[] = ["context", "memory", "performance", "sampling", "mirostat"];
