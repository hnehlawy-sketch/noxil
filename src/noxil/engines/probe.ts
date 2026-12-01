import { execFile } from "node:child_process";
import os from "node:os";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export type GpuInfo = { vendor: string; name: string; vramBytes: number | null; driver: "cuda" | "vulkan" };

export type HardwareProbe = {
  cpu: { model: string; cores: number };
  ramBytes: number;
  gpus: GpuInfo[];
  /** Backend preference for llama.cpp-class engines, best first. */
  backends: ("cuda" | "vulkan" | "cpu")[];
  probedAt: string;
};

const TIMEOUT = 5000;

async function probeCuda(): Promise<GpuInfo[]> {
  try {
    const { stdout } = await execFileAsync("nvidia-smi", ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"], { timeout: TIMEOUT });
    return stdout.trim().split("\n").filter(Boolean).map((line) => {
      const [name, mib] = line.split(",").map((s) => s.trim());
      return { vendor: "nvidia", name: name ?? "NVIDIA GPU", vramBytes: mib && /^\d+$/.test(mib) ? Number(mib) * 1024 * 1024 : null, driver: "cuda" as const };
    });
  } catch {
    return [];
  }
}

/** Vulkan driver presence via vulkaninfo; GPU names when available. VRAM is not reliably exposed: left null. */
async function probeVulkan(): Promise<GpuInfo[]> {
  try {
    const { stdout } = await execFileAsync("vulkaninfo", ["--summary"], { timeout: TIMEOUT });
    const out: GpuInfo[] = [];
    for (const m of stdout.matchAll(/deviceName\s*=\s*(.+)/g)) {
      const name = m[1]!.trim();
      const vendor = /nvidia|geforce|rtx|gtx/i.test(name) ? "nvidia" : /amd|radeon/i.test(name) ? "amd" : /intel/i.test(name) ? "intel" : "other";
      out.push({ vendor, name, vramBytes: null, driver: "vulkan" });
    }
    return out;
  } catch {
    return [];
  }
}

/** Full machine probe (46615669): CPU, RAM, GPUs with Vulkan AND CUDA driver detection. Never throws. */
export async function probeHardware(): Promise<HardwareProbe> {
  const cpus = os.cpus();
  const [cuda, vulkan] = await Promise.all([probeCuda(), probeVulkan()]);
  const gpus: GpuInfo[] = [...cuda];
  for (const v of vulkan) {
    if (!gpus.some((g) => g.name === v.name)) gpus.push(v); // don't double-list a CUDA GPU that also shows in Vulkan
  }
  const backends: HardwareProbe["backends"] = [];
  if (cuda.length) backends.push("cuda");
  if (vulkan.length) backends.push("vulkan");
  backends.push("cpu");
  return {
    cpu: { model: cpus[0]?.model ?? "unknown", cores: cpus.length },
    ramBytes: os.totalmem(),
    gpus,
    backends,
    probedAt: new Date().toISOString(),
  };
}
