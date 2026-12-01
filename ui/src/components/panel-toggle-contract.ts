import type { UiCommandParams } from "@noxil/gateway-protocol";
import {
  KEYBOARD_SHORTCUT_COMBOS,
  matchesShortcutCombo,
} from "../lib/keyboard-shortcut-contract.ts";

export const TERMINAL_PANEL_TOGGLE_EVENT = "noxil:terminal-toggle";
export const TERMINAL_PANEL_DOCK_BOTTOM_EVENT = "noxil:terminal-dock-bottom";
export const BROWSER_PANEL_TOGGLE_EVENT = "noxil:browser-toggle";
export const DESKTOP_PANEL_TOGGLE_EVENT = "noxil:desktop-toggle";
export const PORTAL_PANEL_TOGGLE_EVENT = "noxil:portal-toggle";
export const HOME_PANEL_TOGGLE_EVENT = "noxil:home-toggle";
export const CUSTODIAN_PANEL_TOGGLE_EVENT = "noxil:custodian-toggle";
export const DEBUG_OVERLAY_REQUEST_EVENT = "noxil:debug-overlay-request";
export const KEYBOARD_SHORTCUTS_REQUEST_EVENT = "noxil:keyboard-shortcuts-request";
export const LINK_READER_PANEL_TOGGLE_EVENT = "noxil:link-reader-panel-toggle";
export type LinkReaderPanelToggleDetail = {
  url?: string;
  newTab?: boolean;
  open?: boolean;
  trigger?: HTMLElement;
  agentId?: string;
};

export const PLUGIN_PANEL_TOGGLE_EVENT = "noxil:plugin-panel-toggle";

export type PluginPanelToggleDetail = {
  pluginId: string;
  panelId: string;
  sessionKey: string;
  agentId?: string;
  open: boolean;
  dock?: "bottom" | "right";
  expanded?: boolean;
};

export const UI_COMMAND_EVENT = "noxil:ui-command";

export type UiCommandDetail = UiCommandParams;

export type TerminalPanelToggleDetail = {
  agentId?: string | null;
  dock?: "bottom" | "right";
  expanded?: boolean;
  newSession?: boolean;
  open?: boolean;
  terminalSessionId?: string;
  agentOwned?: boolean;
};

export type BrowserPanelToggleDetail = {
  dock?: "bottom" | "right";
  expanded?: boolean;
  newTab?: boolean;
  open?: boolean;
  url?: string;
  /** User-opened WKWebView tab on the native macOS host. */
  native?: boolean;
};

export type DesktopPanelToggleDetail = {
  dock?: "bottom" | "right";
  expanded?: boolean;
  open?: boolean;
  environmentId?: string;
};

export type PortalPanelToggleDetail = {
  requestId?: string;
  dock?: "bottom" | "right";
  expanded?: boolean;
  open?: boolean;
  portalId?: string;
  environmentId?: string;
};

export function isTerminalPanelShortcut(event: KeyboardEvent): boolean {
  return matchesShortcutCombo(KEYBOARD_SHORTCUT_COMBOS.terminalPanel, event);
}

export function isHomePanelShortcut(event: KeyboardEvent): boolean {
  return matchesShortcutCombo(KEYBOARD_SHORTCUT_COMBOS.homePanel, event);
}
