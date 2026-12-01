import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import { NoxilEngineError, settingsToArgs, validateLlamaCppSettings, type NoxilLlamaCppSettings } from "./settings.js";

/** Embedded llama.cpp server manager (46623683: bundled base install). The binary ships with the app;
 *  NOXIL_LLAMACPP_BIN overrides the path for dev builds. */
export const LLAMACPP_PORT = 8080;
export const LLAMACPP_BASE_URL = `http://127.0.0.1:${LLAMACPP_PORT}`;

export type LlamaServerState = {
  running: boolean;
  pid?: number;
  modelPath?: string;
  settings?: NoxilLlamaCppSettings;
  startedAt?: string;
  lastError?: string;
};

let proc: ChildProcess | null = null;
let state: LlamaServerState = { running: false };

export function resolveLlamaCppBin(env: NodeJS.ProcessEnv = process.env): string | null {
  // Electron exposes process.resourcesPath at runtime; not present in plain node.
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  const candidates = [
    env.NOXIL_LLAMACPP_BIN,
    // Bundled locations relative to the app install (Electron resources layout).
    resourcesPath ? `${resourcesPath}/engines/llama-server` : undefined,
    `${process.cwd()}/engines/llama-server`,
  ].filter((x): x is string => typeof x === "string" && x.length > 0);
  for (const c of candidates) {
    try {
      fs.accessSync(c, fs.constants.X_OK);
      return c;
    } catch { /* next */ }
  }
  return null;
}

export function llamaServerStatus(): LlamaServerState {
  return { ...state };
}

/** Health probe: llama-server /health returns 200 when the model is loaded. */
export async function llamaServerHealthy(baseUrl: string = LLAMACPP_BASE_URL): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3000);
  try {
    const res = await fetch(`${baseUrl}/health`, { signal: ctrl.signal });
    return res.status === 200;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Start the bundled server with a GGUF model and full validated settings. One server at a time. */
export async function startLlamaServer(modelPath: string, settingsInput: unknown = {}): Promise<LlamaServerState> {
  const bin = resolveLlamaCppBin();
  if (!bin) throw new NoxilEngineError("not_available", "llama-server binary not found (bundled engine missing; set NOXIL_LLAMACPP_BIN for dev)");
  if (!fs.existsSync(modelPath)) throw new NoxilEngineError("not_found", `model file not found: ${modelPath}`);
  const settings = validateLlamaCppSettings(settingsInput);
  await stopLlamaServer();
  const args = ["--host", "127.0.0.1", "--port", String(LLAMACPP_PORT), "-m", modelPath, ...settingsToArgs(settings)];
  proc = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
  state = { running: true, pid: proc.pid, modelPath, settings, startedAt: new Date().toISOString() };
  proc.once("exit", (code) => {
    state = { running: false, modelPath, settings, lastError: `llama-server exited with code ${code}` };
    proc = null;
  });
  proc.stderr?.on("data", () => { /* server logs; surfaced via status/health, not captured */ });
  // Wait for readiness (model load can take a while on CPU).
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (!proc) throw new NoxilEngineError("failed", state.lastError ?? "llama-server exited during startup");
    if (await llamaServerHealthy()) return { ...state };
    await new Promise((r) => setTimeout(r, 1000));
  }
  await stopLlamaServer();
  throw new NoxilEngineError("failed", "llama-server did not become healthy within 120s");
}

export async function stopLlamaServer(): Promise<{ stopped: boolean }> {
  if (!proc) {
    state = { running: false };
    return { stopped: false };
  }
  const p = proc;
  proc = null;
  p.kill("SIGTERM");
  await new Promise<void>((resolve) => {
    const t = setTimeout(() => { p.kill("SIGKILL"); resolve(); }, 5000);
    p.once("exit", () => { clearTimeout(t); resolve(); });
  });
  state = { running: false };
  return { stopped: true };
}
