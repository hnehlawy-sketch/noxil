import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type EvalCase = {
  id: string;
  name: string;
  /** Prompt text (sent as a single user message). */
  input: string;
  expect: {
    contains?: string[];
    notContains?: string[];
    /** JavaScript regex source, tested against the completion. */
    regex?: string;
  };
};

export type EvalSuite = {
  id: string;
  name: string;
  cases: EvalCase[];
  createdAt: string;
  updatedAt: string;
};

export type EvalCaseResult = {
  caseId: string;
  name: string;
  pass: boolean;
  failures: string[];
  latencyMs: number;
  content: string; // truncated to 2000 chars
  error?: string;
};

export type EvalRun = {
  id: string;
  suiteId: string;
  suiteName: string;
  providerId?: string;
  model?: string;
  passed: number;
  failed: number;
  total: number;
  passRate: number;
  results: EvalCaseResult[];
  startedAt: string;
  finishedAt: string;
};

export class NoxilEvalError extends Error {
  readonly code: "invalid_params" | "not_found" | "too_large";
  constructor(code: NoxilEvalError["code"], message: string) {
    super(message);
    this.name = "NoxilEvalError";
    this.code = code;
  }
}

export type EvalLimits = { maxSuites: number; maxCases: number; maxRunsKept: number; maxInputChars: number };

const DEFAULT_LIMITS: EvalLimits = { maxSuites: 50, maxCases: 100, maxRunsKept: 20, maxInputChars: 20_000 };

export function evalLimitsFromEnv(env: NodeJS.ProcessEnv = process.env): EvalLimits {
  const raw = env.NOXIL_EVAL_LIMITS;
  if (!raw) return DEFAULT_LIMITS;
  try {
    const p = JSON.parse(raw) as Partial<EvalLimits>;
    const pick = (v: unknown, d: number) => (Number.isInteger(v) && (v as number) > 0 ? (v as number) : d);
    return {
      maxSuites: pick(p.maxSuites, DEFAULT_LIMITS.maxSuites),
      maxCases: pick(p.maxCases, DEFAULT_LIMITS.maxCases),
      maxRunsKept: pick(p.maxRunsKept, DEFAULT_LIMITS.maxRunsKept),
      maxInputChars: pick(p.maxInputChars, DEFAULT_LIMITS.maxInputChars),
    };
  } catch {
    return DEFAULT_LIMITS;
  }
}

const EXPECT_KEYS = new Set(["contains", "notContains", "regex"]);

export function validateSuite(input: unknown, limits: EvalLimits = DEFAULT_LIMITS): { name: string; cases: EvalCase[] } {
  const p = input as Record<string, unknown>;
  const name = typeof p?.name === "string" ? p.name.trim() : "";
  if (!name) throw new NoxilEvalError("invalid_params", "name required");
  if (!Array.isArray(p.cases) || p.cases.length === 0) throw new NoxilEvalError("invalid_params", "cases must be a non-empty array");
  if (p.cases.length > limits.maxCases) throw new NoxilEvalError("too_large", `max ${limits.maxCases} cases per suite`);
  const cases = p.cases.map((c, i): EvalCase => {
    const rc = c as Record<string, unknown>;
    const input = typeof rc?.input === "string" ? rc.input : "";
    if (!input.trim()) throw new NoxilEvalError("invalid_params", `case ${i + 1}: input required`);
    if (input.length > limits.maxInputChars) throw new NoxilEvalError("too_large", `case ${i + 1}: input exceeds ${limits.maxInputChars} chars`);
    const exp = (rc.expect ?? {}) as Record<string, unknown>;
    for (const k of Object.keys(exp)) {
      if (!EXPECT_KEYS.has(k)) throw new NoxilEvalError("invalid_params", `case ${i + 1}: unknown expect key "${k}"`);
    }
    for (const k of ["contains", "notContains"] as const) {
      if (exp[k] !== undefined && (!Array.isArray(exp[k]) || (exp[k] as unknown[]).some((s) => typeof s !== "string"))) {
        throw new NoxilEvalError("invalid_params", `case ${i + 1}: expect.${k} must be a string array`);
      }
    }
    if (exp.regex !== undefined) {
      if (typeof exp.regex !== "string") throw new NoxilEvalError("invalid_params", `case ${i + 1}: expect.regex must be a string`);
      try {
        new RegExp(exp.regex);
      } catch {
        throw new NoxilEvalError("invalid_params", `case ${i + 1}: expect.regex is not a valid regex`);
      }
    }
    return {
      id: typeof rc.id === "string" && rc.id ? rc.id : `case-${i + 1}`,
      name: typeof rc.name === "string" && rc.name.trim() ? rc.name.trim() : `case-${i + 1}`,
      input,
      expect: {
        ...(Array.isArray(exp.contains) ? { contains: exp.contains as string[] } : {}),
        ...(Array.isArray(exp.notContains) ? { notContains: exp.notContains as string[] } : {}),
        ...(typeof exp.regex === "string" ? { regex: exp.regex } : {}),
      },
    };
  });
  return { name, cases };
}

type SuiteFile = { suites: EvalSuite[]; runs: EvalRun[] };

/** Per-scope eval storage: suites + bounded run history, JSON persistence, atomic writes. */
export function openEvalStore(dir: string, limits: EvalLimits = DEFAULT_LIMITS) {
  fs.mkdirSync(dir, { recursive: true });
  const fileFor = (scope: string) => path.join(dir, `${createHash("sha256").update(scope).digest("hex").slice(0, 24)}.json`);

  const load = (scope: string): SuiteFile => {
    try {
      const p = JSON.parse(fs.readFileSync(fileFor(scope), "utf8")) as SuiteFile;
      return { suites: Array.isArray(p.suites) ? p.suites : [], runs: Array.isArray(p.runs) ? p.runs : [] };
    } catch {
      return { suites: [], runs: [] };
    }
  };
  const save = (scope: string, data: SuiteFile) => {
    const f = fileFor(scope);
    const tmp = `${f}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, f);
  };

  return {
    addSuite(scope: string, input: unknown): EvalSuite {
      const data = load(scope);
      const parsed = validateSuite(input, limits);
      const now = new Date().toISOString();
      const existing = data.suites.find((s) => s.name.toLowerCase() === parsed.name.toLowerCase());
      if (existing) {
        existing.cases = parsed.cases;
        existing.updatedAt = now;
        save(scope, data);
        return existing; // same name replaces, like RAG sources
      }
      if (data.suites.length >= limits.maxSuites) throw new NoxilEvalError("too_large", `max ${limits.maxSuites} suites`);
      const suite: EvalSuite = { id: randomUUID(), ...parsed, createdAt: now, updatedAt: now };
      data.suites.push(suite);
      save(scope, data);
      return suite;
    },
    listSuites(scope: string): EvalSuite[] {
      return load(scope).suites;
    },
    getSuite(scope: string, id: string): EvalSuite | null {
      return load(scope).suites.find((s) => s.id === id || s.name === id) ?? null;
    },
    removeSuite(scope: string, id: string): boolean {
      const data = load(scope);
      const suite = data.suites.find((s) => s.id === id || s.name === id);
      if (!suite) return false;
      save(scope, { suites: data.suites.filter((s) => s !== suite), runs: data.runs.filter((r) => r.suiteId !== suite.id) });
      return true;
    },
    recordRun(scope: string, run: EvalRun): void {
      const data = load(scope);
      data.runs.push(run);
      data.runs = data.runs.sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt)).slice(0, limits.maxRunsKept);
      save(scope, data);
    },
    listRuns(scope: string, suiteId?: string): Array<Omit<EvalRun, "results">> {
      return load(scope)
        .runs.filter((r) => !suiteId || r.suiteId === suiteId)
        .map(({ results: _results, ...meta }) => meta);
    },
    getRun(scope: string, runId: string): EvalRun | null {
      return load(scope).runs.find((r) => r.id === runId) ?? null;
    },
  };
}

export type NoxilEvalStore = ReturnType<typeof openEvalStore>;
