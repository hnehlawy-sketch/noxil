import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { HardwareProbe } from "../engines/probe.js";
import { NoxilEngineError } from "../engines/settings.js";

/** Model store entry (46623683): format+engine tags make download -> run a closed loop. */
export type ModelStoreEntry = {
  id: string;
  name: string;
  repoId: string;          // Hugging Face repo, e.g. "bartowski/Llama-3.2-3B-Instruct-GGUF"
  file?: string;           // file within the repo (GGUF filename)
  capability: "text" | "image" | "audio" | "video";
  format: "gguf" | "safetensors" | "onnx" | "diffusers";
  engine: "llamacpp" | "stable-diffusion.cpp" | "piper" | "xtts" | "video-diffusers";
  params?: string;         // e.g. "3B", "SDXL"
  quantization?: string;   // e.g. "Q4_K_M"
  sizeBytes: number;
  minRamBytes: number;     // conservative floor to run at all
  minVramBytes: number;    // 0 = CPU fine
  curated: boolean;        // trusted shortlist vs raw HF search result
  downloads?: number;
  likes?: number;
};

/** Curated trusted shortlist (ranked, well-known publishers). Hardware floors are conservative estimates. */
export const NOXIL_CURATED_MODELS: readonly ModelStoreEntry[] = [
  { id: "llama-3.2-3b-q4", name: "Llama 3.2 3B Instruct (Q4_K_M)", repoId: "bartowski/Llama-3.2-3B-Instruct-GGUF", file: "Llama-3.2-3B-Instruct-Q4_K_M.gguf", capability: "text", format: "gguf", engine: "llamacpp", params: "3B", quantization: "Q4_K_M", sizeBytes: 2_000_000_000, minRamBytes: 4_000_000_000, minVramBytes: 0, curated: true },
  { id: "llama-3.1-8b-q4", name: "Llama 3.1 8B Instruct (Q4_K_M)", repoId: "bartowski/Meta-Llama-3.1-8B-Instruct-GGUF", file: "Meta-Llama-3.1-8B-Instruct-Q4_K_M.gguf", capability: "text", format: "gguf", engine: "llamacpp", params: "8B", quantization: "Q4_K_M", sizeBytes: 4_900_000_000, minRamBytes: 8_000_000_000, minVramBytes: 6_000_000_000, curated: true },
  { id: "qwen2.5-7b-q4", name: "Qwen 2.5 7B Instruct (Q4_K_M)", repoId: "bartowski/Qwen2.5-7B-Instruct-GGUF", file: "Qwen2.5-7B-Instruct-Q4_K_M.gguf", capability: "text", format: "gguf", engine: "llamacpp", params: "7B", quantization: "Q4_K_M", sizeBytes: 4_700_000_000, minRamBytes: 8_000_000_000, minVramBytes: 6_000_000_000, curated: true },
  { id: "mistral-7b-q4", name: "Mistral 7B Instruct v0.3 (Q4_K_M)", repoId: "bartowski/Mistral-7B-Instruct-v0.3-GGUF", file: "Mistral-7B-Instruct-v0.3-Q4_K_M.gguf", capability: "text", format: "gguf", engine: "llamacpp", params: "7B", quantization: "Q4_K_M", sizeBytes: 4_400_000_000, minRamBytes: 8_000_000_000, minVramBytes: 6_000_000_000, curated: true },
  { id: "sdxl-turbo-safetensors", name: "SDXL Turbo", repoId: "stabilityai/sdxl-turbo", capability: "image", format: "safetensors", engine: "stable-diffusion.cpp", params: "SDXL", sizeBytes: 6_900_000_000, minRamBytes: 12_000_000_000, minVramBytes: 8_000_000_000, curated: true },
  { id: "sd1.5-safetensors", name: "Stable Diffusion 1.5", repoId: "stable-diffusion-v1-5/stable-diffusion-v1-5", capability: "image", format: "safetensors", engine: "stable-diffusion.cpp", params: "SD1.5", sizeBytes: 4_300_000_000, minRamBytes: 8_000_000_000, minVramBytes: 4_000_000_000, curated: true },
  { id: "piper-en-us-lessac", name: "Piper en_US Lessac (medium)", repoId: "rhasspy/piper-voices", capability: "audio", format: "onnx", engine: "piper", sizeBytes: 63_000_000, minRamBytes: 1_000_000_000, minVramBytes: 0, curated: true },
];

export type FitVerdict = "runs-well" | "runs-tight" | "too-big" | "unknown-hardware";

/** Hardware-aware fit (46615669): rank what this machine can actually run. */
export function fitScore(entry: ModelStoreEntry, hw: HardwareProbe | null): { verdict: FitVerdict; score: number; reason: string } {
  if (!hw) return { verdict: "unknown-hardware", score: 0, reason: "no hardware probe yet" };
  const bestVram = Math.max(0, ...hw.gpus.map((g) => g.vramBytes ?? 0));
  if (entry.minVramBytes > 0 && bestVram >= entry.minVramBytes) {
    return { verdict: "runs-well", score: 3, reason: `fits GPU (${Math.round(bestVram / 1e9)} GB VRAM)` };
  }
  if (entry.minVramBytes > 0 && bestVram > 0 && bestVram < entry.minVramBytes && hw.ramBytes >= entry.minRamBytes * 1.5) {
    return { verdict: "runs-tight", score: 2, reason: "VRAM short; will run partially offloaded to RAM (slower)" };
  }
  if (hw.ramBytes >= entry.minRamBytes * 1.25) return { verdict: "runs-well", score: entry.minVramBytes > 0 ? 2 : 3, reason: entry.minVramBytes > 0 ? "CPU/RAM only (slower)" : "fits RAM" };
  if (hw.ramBytes >= entry.minRamBytes) return { verdict: "runs-tight", score: 1, reason: "at the RAM floor; expect pressure" };
  return { verdict: "too-big", score: -1, reason: `needs ~${Math.round(entry.minRamBytes / 1e9)} GB RAM` };
}

export type ModelInstallState = { id: string; path: string; sizeBytes: number; installedAt: string };

type InstallFile = { installs: ModelInstallState[] };

/** Local install registry: downloaded models on disk (NOXIL_MODELS_DIR). */
export function openModelInstalls(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "installs.json");
  const load = (): ModelInstallState[] => {
    try {
      return (JSON.parse(fs.readFileSync(file, "utf8")) as InstallFile).installs ?? [];
    } catch { return []; }
  };
  const save = (installs: ModelInstallState[]) => {
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ installs }));
    fs.renameSync(tmp, file);
  };
  return {
    dir,
    list: load,
    get: (id: string) => load().find((i) => i.id === id) ?? null,
    add(entry: ModelStoreEntry, filePath: string): ModelInstallState {
      const installs = load().filter((i) => i.id !== entry.id);
      const st = { id: entry.id, path: filePath, sizeBytes: entry.sizeBytes, installedAt: new Date().toISOString() };
      installs.push(st);
      save(installs);
      return st;
    },
    remove(id: string): boolean {
      const installs = load();
      const kept = installs.filter((i) => i.id !== id);
      if (kept.length === installs.length) return false;
      const gone = installs.find((i) => i.id === id);
      if (gone) try { fs.unlinkSync(gone.path); } catch { /* file may be gone already */ }
      save(kept);
      return true;
    },
    /** Stable on-disk filename for a store entry. */
    destPath(entry: ModelStoreEntry): string {
      const ext = entry.format === "gguf" ? ".gguf" : entry.format === "safetensors" ? ".safetensors" : entry.format === "onnx" ? ".onnx" : ".bin";
      return path.join(dir, `${entry.id}-${createHash("sha256").update(entry.repoId).digest("hex").slice(0, 8)}${ext}`);
    },
  };
}

/** HF resolve URL for direct download (resolver bucket = highest rate limits, see research doc). */
export function hfResolveUrl(entry: ModelStoreEntry): string {
  const file = entry.file ?? "";
  return `https://huggingface.co/${entry.repoId}/resolve/main/${file}`;
}

/** HF model search for the store's browse view. Token optional (public search works without). */
export async function hfSearchModels(query: string, token?: string | null, limit = 20): Promise<ModelStoreEntry[]> {
  const url = `https://huggingface.co/api/models?search=${encodeURIComponent(query)}&filter=gguf&sort=downloads&direction=-1&limit=${Math.min(limit, 50)}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await fetch(url, { ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}), signal: ctrl.signal });
    if (!res.ok) throw new NoxilEngineError("failed", `HF search HTTP ${res.status}`);
    const rows = (await res.json()) as Array<{ id: string; downloads?: number; likes?: number }>;
    return rows.map((r) => ({
      id: `hf-${r.id.replace(/[^a-z0-9.-]/gi, "-").toLowerCase()}`,
      name: r.id,
      repoId: r.id,
      capability: "text" as const,
      format: "gguf" as const,
      engine: "llamacpp" as const,
      sizeBytes: 0, // unknown until a file is picked
      minRamBytes: 0,
      minVramBytes: 0,
      curated: false,
      ...(r.downloads !== undefined ? { downloads: r.downloads } : {}),
      ...(r.likes !== undefined ? { likes: r.likes } : {}),
    }));
  } finally {
    clearTimeout(timer);
  }
}
