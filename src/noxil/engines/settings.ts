/** Full llama.cpp server settings (46616652): passthrough of the complete parameter set, validated, not a subset.
 *  Field names mirror llama-server flags; null/undefined = engine default. */
export type NoxilLlamaCppSettings = {
  contextSize?: number;          // -c
  threads?: number;              // -t
  threadsBatch?: number;         // -tb
  gpuLayers?: number;            // -ngl (0 = CPU only, 999 = all)
  mainGpu?: number;              // -mg
  tensorSplit?: string;          // -ts "3,1"
  batchSize?: number;            // -b
  ubatchSize?: number;           // -ub
  temperature?: number;          // --temp
  topP?: number;                 // --top-p
  topK?: number;                 // --top-k
  minP?: number;                 // --min-p
  typicalP?: number;             // --typical
  repeatPenalty?: number;        // --repeat-penalty
  repeatLastN?: number;          // --repeat-last-n
  presencePenalty?: number;      // --presence-penalty
  frequencyPenalty?: number;     // --frequency-penalty
  mirostat?: 0 | 1 | 2;          // --mirostat
  mirostatTau?: number;          // --mirostat-tau
  mirostatEta?: number;          // --mirostat-eta
  seed?: number;                 // --seed (-1 = random)
  maxPredict?: number;           // -n
  flashAttention?: boolean;      // -fa
  noMmap?: boolean;              // --no-mmap
  mlock?: boolean;               // --mlock
  cacheTypeK?: string;           // --cache-type-k (f16, q8_0, ...)
  cacheTypeV?: string;           // --cache-type-v
  ropeScaling?: string;          // --rope-scaling
  ropeFreqBase?: number;         // --rope-freq-base
  ropeFreqScale?: number;        // --rope-freq-scale
  ctxShift?: boolean;            // --context-shift
  parallelSlots?: number;        // -np
  contBatching?: boolean;        // --cont-batching
};

export class NoxilEngineError extends Error {
  readonly code: "invalid_params" | "not_found" | "not_available" | "failed";
  constructor(code: NoxilEngineError["code"], message: string) {
    super(message);
    this.name = "NoxilEngineError";
    this.code = code;
  }
}

const INT_RANGES: Record<string, [number, number]> = {
  contextSize: [1, 2_000_000], threads: [1, 512], threadsBatch: [1, 512], gpuLayers: [0, 999],
  mainGpu: [0, 64], batchSize: [1, 65536], ubatchSize: [1, 65536], topK: [-1, 1000],
  repeatLastN: [-1, 4096], seed: [-1, 2 ** 31], maxPredict: [-1, 1_000_000], parallelSlots: [1, 64],
};
const FLOAT_RANGES: Record<string, [number, number]> = {
  temperature: [0, 5], topP: [0, 1], minP: [0, 1], typicalP: [0, 1],
  repeatPenalty: [0, 3], presencePenalty: [-2, 2], frequencyPenalty: [-2, 2],
  mirostatTau: [0, 10], mirostatEta: [0, 1], ropeFreqBase: [0, 10_000_000], ropeFreqScale: [0, 100],
};

export function validateLlamaCppSettings(input: unknown): NoxilLlamaCppSettings {
  if (typeof input !== "object" || input === null) throw new NoxilEngineError("invalid_params", "settings must be an object");
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (k in INT_RANGES) {
      const [lo, hi] = INT_RANGES[k]!;
      if (!Number.isInteger(v) || (v as number) < lo || (v as number) > hi) throw new NoxilEngineError("invalid_params", `${k} must be an integer in [${lo}, ${hi}]`);
      out[k] = v;
    } else if (k in FLOAT_RANGES) {
      const [lo, hi] = FLOAT_RANGES[k]!;
      if (typeof v !== "number" || v < lo || v > hi) throw new NoxilEngineError("invalid_params", `${k} must be a number in [${lo}, ${hi}]`);
      out[k] = v;
    } else if (k === "mirostat") {
      if (v !== 0 && v !== 1 && v !== 2) throw new NoxilEngineError("invalid_params", "mirostat must be 0, 1 or 2");
      out[k] = v;
    } else if (["flashAttention", "noMmap", "mlock", "ctxShift", "contBatching"].includes(k)) {
      if (typeof v !== "boolean") throw new NoxilEngineError("invalid_params", `${k} must be boolean`);
      out[k] = v;
    } else if (["tensorSplit", "cacheTypeK", "cacheTypeV", "ropeScaling"].includes(k)) {
      if (typeof v !== "string" || v.length > 100) throw new NoxilEngineError("invalid_params", `${k} must be a short string`);
      out[k] = v;
    } else {
      throw new NoxilEngineError("invalid_params", `unknown setting "${k}"`);
    }
  }
  return out as NoxilLlamaCppSettings;
}

/** Render validated settings as llama-server CLI args. */
export function settingsToArgs(s: NoxilLlamaCppSettings): string[] {
  const args: string[] = [];
  const num = (flag: string, v?: number) => { if (v !== undefined) args.push(flag, String(v)); };
  const str = (flag: string, v?: string) => { if (v !== undefined) args.push(flag, v); };
  const bool = (flag: string, v?: boolean) => { if (v) args.push(flag); };
  num("-c", s.contextSize); num("-t", s.threads); num("-tb", s.threadsBatch); num("-ngl", s.gpuLayers);
  num("-mg", s.mainGpu); str("-ts", s.tensorSplit); num("-b", s.batchSize); num("-ub", s.ubatchSize);
  num("--temp", s.temperature); num("--top-p", s.topP); num("--top-k", s.topK); num("--min-p", s.minP);
  num("--typical", s.typicalP); num("--repeat-penalty", s.repeatPenalty); num("--repeat-last-n", s.repeatLastN);
  num("--presence-penalty", s.presencePenalty); num("--frequency-penalty", s.frequencyPenalty);
  num("--mirostat", s.mirostat); num("--mirostat-tau", s.mirostatTau); num("--mirostat-eta", s.mirostatEta);
  num("--seed", s.seed); num("-n", s.maxPredict);
  bool("-fa", s.flashAttention); bool("--no-mmap", s.noMmap); bool("--mlock", s.mlock);
  str("--cache-type-k", s.cacheTypeK); str("--cache-type-v", s.cacheTypeV);
  str("--rope-scaling", s.ropeScaling); num("--rope-freq-base", s.ropeFreqBase); num("--rope-freq-scale", s.ropeFreqScale);
  if (s.ctxShift === false) args.push("--no-context-shift");
  num("-np", s.parallelSlots); bool("--cont-batching", s.contBatching);
  return args;
}
