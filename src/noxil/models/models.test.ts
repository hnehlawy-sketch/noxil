import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { fitScore, hfResolveUrl, NOXIL_CURATED_MODELS, openModelInstalls } from "./store.js";

const hwCpu = { cpu: { model: "x", cores: 8 }, ramBytes: 16e9, gpus: [], backends: ["cpu" as const], probedAt: "" };

describe("model store", () => {
  it("curated entries all carry format+engine tags", () => {
    for (const m of NOXIL_CURATED_MODELS) {
      expect(m.format).toBeTruthy();
      expect(m.engine).toBeTruthy();
      expect(m.repoId).toContain("/");
    }
  });
  it("fit scoring handles cpu-only, gpu, too-big, unknown", () => {
    const small = NOXIL_CURATED_MODELS.find((m) => m.id === "llama-3.2-3b-q4")!;
    expect(fitScore(small, hwCpu).verdict).toBe("runs-well");
    const hwGpu = { ...hwCpu, gpus: [{ vendor: "nvidia", name: "RTX", vramBytes: 12e9, driver: "cuda" as const }], backends: ["cuda" as const, "cpu" as const] };
    expect(fitScore(NOXIL_CURATED_MODELS.find((m) => m.id === "llama-3.1-8b-q4")!, hwGpu).verdict).toBe("runs-well");
    expect(fitScore({ ...small, id: "huge", minRamBytes: 500e9 }, hwCpu).verdict).toBe("too-big");
    expect(fitScore(small, null).verdict).toBe("unknown-hardware");
  });
  it("install registry: add/get/remove, resolve URL, persistence", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "noxil-models-test-"));
    const inst = openModelInstalls(dir);
    const e = NOXIL_CURATED_MODELS[0]!;
    expect(inst.destPath(e)).toMatch(/\.gguf$/);
    expect(hfResolveUrl(e)).toBe(`https://huggingface.co/${e.repoId}/resolve/main/${e.file}`);
    inst.add(e, inst.destPath(e));
    expect(openModelInstalls(dir).get(e.id)?.path).toBe(inst.destPath(e));
    expect(inst.remove(e.id)).toBe(true);
    expect(inst.remove(e.id)).toBe(false);
  });
});
