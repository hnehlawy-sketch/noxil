import { execFile } from "node:child_process";

/** Read-only state for the Sandbox screen (docs/design COVERAGE: "needs backend").
 *  The actual isolation is the upstream agent sandbox (config `agents.defaults.sandbox`, Docker backend);
 *  this only reports whether it can run here and how it is configured, so the screen can show
 *  honest states instead of a scripted demo. It never starts, changes or removes anything. */
export type SandboxMode = "off" | "non-main" | "all";
export type SandboxDockerState = "ready" | "not-installed" | "daemon-down" | "unknown";

export type SandboxStatus = {
  /** Can a sandbox run on this machine right now. */
  available: boolean;
  docker: { state: SandboxDockerState; version?: string };
  config: { mode: SandboxMode; backend: string | null; workspaceAccess: "none" | "ro" | "rw" | null };
  /** One of the screen states: "unavailable" (no Docker), "off" (available but mode off), "active". */
  state: "unavailable" | "off" | "active";
  /** Short, user-safe hint for the empty or error state. */
  hint?: string;
};

export type SandboxConfigInput = { mode?: unknown; backend?: unknown; workspaceAccess?: unknown } | undefined;
export type DockerProbe = () => Promise<{ state: SandboxDockerState; version?: string }>;

export function normalizeSandboxConfig(raw: SandboxConfigInput): SandboxStatus["config"] {
  const mode: SandboxMode = raw?.mode === "all" || raw?.mode === "non-main" ? raw.mode : "off";
  const wa = raw?.workspaceAccess;
  return {
    mode,
    backend: typeof raw?.backend === "string" && raw.backend ? raw.backend : null,
    workspaceAccess: wa === "none" || wa === "ro" || wa === "rw" ? wa : null,
  };
}

export function buildSandboxStatus(raw: SandboxConfigInput, docker: Awaited<ReturnType<DockerProbe>>): SandboxStatus {
  const config = normalizeSandboxConfig(raw);
  // A non-docker backend is not probed here; treat it as available when configured explicitly.
  const customBackend = config.backend !== null && config.backend !== "docker";
  const available = customBackend || docker.state === "ready";
  const state: SandboxStatus["state"] = !available ? "unavailable" : config.mode === "off" ? "off" : "active";
  const hint =
    state === "unavailable"
      ? docker.state === "not-installed"
        ? "Docker is not installed. Install Docker Desktop to run agents in a sandbox."
        : docker.state === "daemon-down"
          ? "Docker is installed but not running. Start Docker Desktop."
          : "Could not check Docker."
      : state === "off"
        ? "Sandbox is available but turned off (mode: off)."
        : undefined;
  return { available, docker, config, state, ...(hint ? { hint } : {}) };
}

export const probeDocker: DockerProbe = () =>
  new Promise((resolve) => {
    execFile("docker", ["version", "--format", "{{.Server.Version}}"], { timeout: 4000 }, (err, stdout, stderr) => {
      if (!err) return resolve({ state: "ready", version: String(stdout).trim() || undefined });
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "ENOENT") return resolve({ state: "not-installed" });
      if (/daemon|connect|socket|pipe/i.test(String(stderr))) return resolve({ state: "daemon-down" });
      resolve({ state: "unknown" });
    });
  });
