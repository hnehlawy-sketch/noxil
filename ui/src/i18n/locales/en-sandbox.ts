import type { TranslationMap } from "../lib/types.ts";
import { en } from "./en.ts";

const enSandbox = {
  sandbox: {
    title: "Sandbox",
    intro: "A sandbox runs your agents in an isolated box, so they cannot touch the rest of your computer. It is free.",
    refresh: "Check again",
    loading: "Checking this computer",
    offline: "Noxil is not connected to the gateway.",
    error: "Could not check the sandbox: {error}",
    stateActive: "Sandbox is on",
    stateOff: "Sandbox is off",
    stateUnavailable: "Sandbox cannot run here",
    activeBody: "Agents run inside the sandbox.",
    offBody: "The sandbox is ready, but it is turned off. Agents run normally on this computer.",
    unavailableBody: "This computer cannot run a sandbox right now.",
    dockerNotInstalled: "Docker is not installed. Install Docker Desktop to run agents in a sandbox.",
    dockerDown: "Docker is installed but not running. Start Docker Desktop, then check again.",
    dockerUnknown: "Could not check Docker.",
    docker: "Docker",
    dockerReady: "Ready",
    dockerVersion: "Ready, version {version}",
    dockerMissing: "Not installed",
    dockerStopped: "Not running",
    dockerOther: "Unknown",
    mode: "Mode",
    modeOff: "Off",
    modeNonMain: "Everything except your main agent",
    modeAll: "All agents",
    backend: "Backend",
    backendNone: "Default",
    access: "Access to your files",
    accessNone: "None",
    accessRo: "Read only",
    accessRw: "Read and write",
    accessUnset: "Not set",
    changeNote: "To change the mode, edit it in Config under agents, defaults, sandbox.",
  },
} satisfies TranslationMap;

export const registerSandboxEnglish = Object.assign(
  () => Object.assign(en.sandbox, enSandbox.sandbox),
  { catalog: enSandbox },
);
