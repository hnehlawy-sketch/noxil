import type { TranslationMap } from "../lib/types.ts";
import { en } from "./en.ts";

const enModelStore = {
  modelStore: {
    title: "Model store",
    intro: "Curated models you can run on this device, ranked by how well they fit your hardware.",
    hardware: "This device",
    cores: "{count} CPU cores",
    ram: "{size} RAM",
    gpu: "{name}, {vram}",
    noGpu: "No GPU found",
    backend: "Backends: {list}",
    all: "All",
    text: "Text",
    image: "Image",
    video: "Video",
    audio: "Audio",
    fitRunsWell: "Runs well",
    fitRunsTight: "Runs tight",
    fitTooBig: "Too big",
    fitUnknown: "Fit unknown",
    install: "Install",
    installing: "Downloading… this can take a while for large models.",
    installed: "Installed",
    remove: "Remove",
    removeConfirm: "Delete {name} from this device?",
    run: "Run",
    stop: "Stop",
    running: "Running",
    starting: "Starting…",
    empty: "No models in this category yet.",
    refresh: "Refresh",
    error: "Something went wrong. {error}",
    offline: "Reconnect to the gateway to browse models.",
    engineMissing: "The local engine is not available on this device.",
    curated: "Curated",
  },
} satisfies TranslationMap;

export const registerModelStoreEnglish = Object.assign(
  () => Object.assign(en.modelStore, enModelStore.modelStore),
  { catalog: enModelStore },
);
