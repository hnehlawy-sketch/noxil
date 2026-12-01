import type { TranslationMap } from "../lib/types.ts";
import { en } from "./en.ts";

const enWorkspace = {
  workspace: {
    title: "Workspace",
    files: "Files",
    chat: "Agent",
    editor: "Editor",
    preview: "Preview",
    terminal: "Terminal",
    save: "Save",
    previewBuffer: "editor buffer",
    live: "Live",
    running: "Running",
    portPlaceholder: "Dev server port, e.g. 5173",
    openPort: "Open",
    closePort: "Close",
    portInvalid: "Enter a port between 1 and 65535.",
    portalFailed: "Could not open the dev server preview. Is it running? {error}",
    idle: "Idle",
    saved: "Saved",
    unsaved: "Unsaved changes",
    saving: "Saving…",
    loadingFiles: "Loading files…",
    noFiles: "No files yet. Ask the agent to create one, or add a file.",
    newFile: "New file",
    newFilePrompt: "File path (for example src/index.html)",
    delete: "Delete file",
    deleteConfirm: "Delete {path}? This cannot be undone.",
    pickFile: "Pick a file to edit.",
    missing: "This file does not exist yet. Saving creates it.",
    refresh: "Refresh",
    offline: "Reconnect to the gateway to load files.",
    readOnly: "Your role can read files but not change them.",
    previewEmpty: "Open an HTML, SVG or Markdown file to preview it here.",
    previewNote: "Static preview of the editor text in an isolated frame. Enter a dev server port above to preview a running app.",
    previewText: "No visual preview for this file type.",
    needsBackendTitle: "Project folders need backend support",
    needsBackend:
      "Today the gateway exposes the agent's workspace files only. Browsing a full project folder and running a dev server for a live app preview needs backend methods that do not exist yet.",
    terminalOff: "The terminal is turned off on this gateway.",
    terminalOffHint: "Enable it in the gateway settings to run commands here.",
    error: "Could not load or save the file. {error}",
    conflict: "This file changed elsewhere. Refresh to load the latest version.",
  },
} satisfies TranslationMap;

export const registerWorkspaceEnglish = Object.assign(
  () => Object.assign(en.workspace, enWorkspace.workspace),
  { catalog: enWorkspace },
);
