import { NOXIL_MEMORY_KINDS, type NoxilMemoryDraft, type NoxilMemoryKind, type NoxilMemoryPatch, type NoxilMemoryRecord, type NoxilMemoryStore } from "./store.js";

/** Validation and the write/read operations the gateway methods expose. */

export const NOXIL_MEMORY_LIMITS = {
  textMax: 4000,
  queryMax: 500,
  listDefault: 50,
  listMax: 200,
  recallDefault: 10,
  recallMax: 20,
  ttlMaxSeconds: 10 * 365 * 24 * 3600,
} as const;

export class NoxilMemoryError extends Error {
  readonly code: "invalid_params" | "not_found";
  constructor(code: NoxilMemoryError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

export function parseKind(v: unknown): NoxilMemoryKind {
  if (typeof v === "string" && (NOXIL_MEMORY_KINDS as readonly string[]).includes(v)) return v as NoxilMemoryKind;
  throw new NoxilMemoryError("invalid_params", `kind must be one of ${NOXIL_MEMORY_KINDS.join(", ")}`);
}

export function parseText(v: unknown): string {
  if (typeof v !== "string" || !v.trim()) throw new NoxilMemoryError("invalid_params", "text is required");
  const t = v.trim();
  if (t.length > NOXIL_MEMORY_LIMITS.textMax) throw new NoxilMemoryError("invalid_params", `text exceeds ${NOXIL_MEMORY_LIMITS.textMax} chars`);
  return t;
}

export function parseConfidence(v: unknown): number | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== "number" || !Number.isFinite(v)) throw new NoxilMemoryError("invalid_params", "confidence must be a number");
  return Math.min(1, Math.max(0, v));
}

export function parseTtl(v: unknown): number | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== "number" || !Number.isInteger(v) || v <= 0 || v > NOXIL_MEMORY_LIMITS.ttlMaxSeconds) {
    throw new NoxilMemoryError("invalid_params", "ttlSeconds must be a positive integer");
  }
  return v;
}

function parseSource(v: unknown): string | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== "string" || v.length > 200) throw new NoxilMemoryError("invalid_params", "source must be a string of at most 200 chars");
  return v;
}

export function parseDraft(scope: string, params: Record<string, unknown>): NoxilMemoryDraft {
  return {
    scope,
    kind: params.kind === undefined ? "fact" : parseKind(params.kind),
    text: parseText(params.text),
    ...(parseSource(params.source) !== undefined ? { source: parseSource(params.source) } : {}),
    ...(parseConfidence(params.confidence) !== undefined ? { confidence: parseConfidence(params.confidence) } : {}),
    ...(parseTtl(params.ttlSeconds) !== undefined ? { ttlSeconds: parseTtl(params.ttlSeconds) } : {}),
  };
}

export function parsePatch(params: Record<string, unknown>): NoxilMemoryPatch {
  const patch: NoxilMemoryPatch = {};
  if (params.text !== undefined) patch.text = parseText(params.text);
  if (params.kind !== undefined) patch.kind = parseKind(params.kind);
  if (params.confidence !== undefined) patch.confidence = parseConfidence(params.confidence);
  if (params.ttlSeconds !== undefined) patch.ttlSeconds = parseTtl(params.ttlSeconds);
  if (Object.keys(patch).length === 0) throw new NoxilMemoryError("invalid_params", "patch is empty");
  return patch;
}

export function parseId(params: Record<string, unknown>): string {
  const id = params.id;
  if (typeof id !== "string" || !/^mem_[A-Za-z0-9_-]{12}$/.test(id)) throw new NoxilMemoryError("invalid_params", "id must be a memory id (mem_...)");
  return id;
}

export function parseKinds(v: unknown): NoxilMemoryKind[] | undefined {
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.length === 0) throw new NoxilMemoryError("invalid_params", "kinds must be a non-empty array");
  return v.map(parseKind);
}

export function parseLimit(v: unknown, dflt: number, max: number): number {
  if (v === undefined) return dflt;
  if (typeof v !== "number" || !Number.isInteger(v) || v <= 0) throw new NoxilMemoryError("invalid_params", "limit must be a positive integer");
  return Math.min(v, max);
}

export function parseSince(v: unknown): number | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) throw new NoxilMemoryError("invalid_params", "since must be a unix-ms timestamp");
  return v;
}

export function parseOffset(v: unknown): number {
  if (v === undefined) return 0;
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0) throw new NoxilMemoryError("invalid_params", "cursor must be a non-negative integer offset");
  return v;
}

export function toWire(r: NoxilMemoryRecord) {
  return {
    id: r.id, kind: r.kind, text: r.text, source: r.source, confidence: r.confidence,
    createdAt: r.createdAt, updatedAt: r.updatedAt,
    ...(r.ttlSeconds !== undefined ? { ttlSeconds: r.ttlSeconds } : {}),
    accessCount: r.accessCount,
  };
}

export function parseImportRecords(v: unknown): NoxilMemoryRecord[] {
  if (!Array.isArray(v) || v.length === 0) throw new NoxilMemoryError("invalid_params", "records must be a non-empty array");
  if (v.length > 5000) throw new NoxilMemoryError("invalid_params", "at most 5000 records per import");
  return v.map((raw, i) => {
    const p = (raw ?? {}) as Record<string, unknown>;
    try {
      const draft = parseDraft("import", p);
      return {
        id: typeof p.id === "string" ? p.id : `import_${i}`,
        scope: "import",
        kind: draft.kind,
        text: draft.text,
        source: draft.source ?? "",
        confidence: draft.confidence ?? 1,
        createdAt: typeof p.createdAt === "number" ? p.createdAt : Date.now(),
        updatedAt: typeof p.updatedAt === "number" ? p.updatedAt : Date.now(),
        ...(draft.ttlSeconds !== undefined ? { ttlSeconds: draft.ttlSeconds } : {}),
        accessCount: 0,
      };
    } catch (e) {
      throw new NoxilMemoryError("invalid_params", `records[${i}]: ${(e as Error).message}`);
    }
  });
}
