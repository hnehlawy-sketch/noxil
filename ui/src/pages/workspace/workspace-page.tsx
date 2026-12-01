import "../chat/route-entry.ts";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { syntaxHighlighting } from "@codemirror/language";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, highlightSpecialChars, keymap, lineNumbers } from "@codemirror/view";
import { classHighlighter } from "@lezer/highlight";
import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import { ShellLayoutBoundary } from "../../app/shell-layout-traits-solid.tsx";
import { loadCodeLanguage } from "../../components/code-language.ts";
import { Icon } from "../../components/solid/icon.tsx";
import { TerminalPanelHost } from "../../components/terminal/terminal-panel-registration.tsx";
import { registerWorkspaceEnglish } from "../../i18n/locales/en-workspace.ts";
import { formatUiError } from "../../lib/format-error.ts";
import {
  projectAgentSelection,
  projectApplicationConfig,
  projectGateway,
} from "../../lib/reactive/application.ts";
import { projectTheme } from "../../lib/reactive/theme.ts";
import { useApplication } from "../../lib/reactive/context.ts";
import { registerEnglishCatalog, t } from "../../lib/reactive/i18n.ts";
import { normalizeAgentId } from "../../lib/sessions/session-key.ts";
import { isTerminalAvailable } from "../../lib/terminal-availability.ts";
import { ChatPaneView } from "../chat/chat-pane.tsx";
import "./workspace.css";

registerEnglishCatalog(registerWorkspaceEnglish);

type TreeEntry = { path: string; name: string; kind: "file" | "directory"; size?: number };
type TreeResult = { entries?: TreeEntry[]; truncated?: boolean } | null;
type ReadResult = { path?: string; content?: string; hash?: string } | null;
type WriteResult = { path?: string; hash?: string; created?: boolean } | null;

function previewKind(name: string): "html" | "markdown" | "none" {
  const lower = name.toLowerCase();
  if (/\.(html?|svg)$/.test(lower)) return "html";
  if (/\.(md|markdown|txt)$/.test(lower)) return "markdown";
  return "none";
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function previewDoc(name: string, text: string): string {
  if (previewKind(name) === "html") return text;
  return `<!doctype html><meta charset="utf-8"><style>body{font:15px/1.6 system-ui,sans-serif;color:#0f1b3d;margin:20px;white-space:pre-wrap}</style>${escapeHtml(text)}`;
}

export function WorkspacePage() {
  const context = useApplication();
  const gateway = projectGateway(context.gateway);
  const config = projectApplicationConfig(context.config);
  const selection = projectAgentSelection(context.agentSelection);
  const theme = projectTheme(context.theme);
  const snapshot = () => gateway.read().snapshot;
  const connected = () => snapshot().phase === "connected" && Boolean(snapshot().client);
  const agentId = () => selection.read().state.selectedId ?? snapshot().assistantAgentId ?? "main";
  const terminalAvailable = () =>
    isTerminalAvailable(snapshot(), config.read().terminalEnabled ?? false);

  const [entries, setEntries] = createSignal<TreeEntry[]>([]);
  const [collapsed, setCollapsed] = createSignal<Record<string, boolean>>({});
  const [loadingFiles, setLoadingFiles] = createSignal(false);
  const [active, setActive] = createSignal<string | null>(null);
  const [saved, setSaved] = createSignal("");
  const [draft, setDraft] = createSignal("");
  const [hash, setHash] = createSignal<string | undefined>(undefined);
  const [status, setStatus] = createSignal<"idle" | "saving" | "error">("idle");
  const [message, setMessage] = createSignal("");
  const dirty = () => draft() !== saved();
  const [port, setPort] = createSignal("");
  const [portal, setPortal] = createSignal<{ id: string; url: string; port: number } | null>(null);
  const [portalError, setPortalError] = createSignal("");

  const openPortal = async () => {
    const n = Number(port());
    if (!Number.isInteger(n) || n < 1 || n > 65535) {
      setPortalError(t("workspace.portInvalid"));
      return;
    }
    try {
      const res = await request<{ id: string; url?: string; publicUrl?: string; port: number } | null>(
        "portal.open",
        { port: n, title: t("workspace.preview") },
      );
      const url = res?.url ?? res?.publicUrl;
      if (!res || !url) throw new Error("no url");
      setPortal({ id: res.id, url, port: res.port });
      setPortalError("");
    } catch (error) {
      setPortalError(t("workspace.portalFailed", { error: formatUiError(error) }));
    }
  };
  const closePortal = async () => {
    const current = portal();
    setPortal(null);
    if (current) {
      try {
        await request("portal.close", { id: current.id });
      } catch {
        /* the portal list reconciles on next open */
      }
    }
  };

  let view: EditorView | null = null;
  const language = new Compartment();
  let applying = false;

  const request = async <T,>(method: string, params: Record<string, unknown>) => {
    const client = snapshot().client;
    if (!client) throw new Error("offline");
    return (await client.request(method, params)) as T;
  };

  const rows = createMemo(() => {
    const hidden = collapsed();
    const sorted = [...entries()].sort((x, y) => {
      const xs = x.path.split("/");
      const ys = y.path.split("/");
      for (let i = 0; i < Math.min(xs.length, ys.length); i++) {
        if (xs[i] !== ys[i]) {
          const xDir = i < xs.length - 1 || x.kind === "directory";
          const yDir = i < ys.length - 1 || y.kind === "directory";
          if (xDir !== yDir) return xDir ? -1 : 1;
          return xs[i]!.localeCompare(ys[i]!);
        }
      }
      return xs.length - ys.length;
    });
    return sorted
      .filter((e) => {
        const parts = e.path.split("/");
        for (let i = 1; i < parts.length; i++) {
          if (hidden[parts.slice(0, i).join("/")]) return false;
        }
        return true;
      })
      .map((e) => ({ ...e, depth: e.path.split("/").length - 1 }));
  });

  const loadTree = async () => {
    if (!connected()) return;
    setLoadingFiles(true);
    try {
      const res = await request<TreeResult>("noxil.workspace.tree", { path: "", depth: 8 });
      setEntries(res?.entries ?? []);
      setStatus("idle");
      if (!active()) {
        const first =
          res?.entries?.find((f) => f.kind === "file" && /^index\.html?$/i.test(f.name)) ??
          res?.entries?.find((f) => f.kind === "file");
        if (first) void open(first.path);
      }
    } catch (error) {
      setStatus("error");
      setMessage(t("workspace.error", { error: formatUiError(error) }));
    } finally {
      setLoadingFiles(false);
    }
  };

  const open = async (path: string) => {
    setActive(path);
    try {
      const res = await request<ReadResult>("noxil.workspace.read", { path });
      const content = res?.content ?? "";
      setSaved(content);
      setDraft(content);
      setHash(res?.hash);
      setStatus("idle");
      setMessage("");
      setEditorText(path, content);
    } catch (error) {
      setStatus("error");
      setMessage(t("workspace.error", { error: formatUiError(error) }));
    }
  };

  const save = async () => {
    const path = active();
    if (!path || !dirty() || status() === "saving") return;
    setStatus("saving");
    const content = draft();
    try {
      const res = await request<WriteResult>("noxil.workspace.write", {
        path,
        content,
        ...(hash() ? { expectedHash: hash() } : {}),
      });
      setSaved(content);
      setHash(res?.hash);
      setStatus("idle");
      setMessage("");
    } catch (error) {
      setStatus("error");
      const text = String(formatUiError(error));
      setMessage(text.includes("conflict") ? t("workspace.conflict") : t("workspace.error", { error: text }));
    }
  };

  const createFile = async () => {
    const name = window.prompt(t("workspace.newFilePrompt"));
    if (!name?.trim()) return;
    try {
      await request<WriteResult>("noxil.workspace.write", { path: name.trim(), content: "" });
      await loadTree();
      void open(name.trim());
    } catch (error) {
      setStatus("error");
      setMessage(t("workspace.error", { error: formatUiError(error) }));
    }
  };

  const createFolder = async () => {
    const name = window.prompt(t("workspace.newFolderPrompt"));
    if (!name?.trim()) return;
    try {
      await request("noxil.workspace.mkdir", { path: name.trim() });
      await loadTree();
    } catch (error) {
      setStatus("error");
      setMessage(t("workspace.error", { error: formatUiError(error) }));
    }
  };

  const renameActive = async () => {
    const from = active();
    if (!from) return;
    const to = window.prompt(t("workspace.renamePrompt"), from);
    if (!to?.trim() || to.trim() === from) return;
    try {
      await request("noxil.workspace.rename", { from, to: to.trim() });
      setActive(to.trim());
      await loadTree();
    } catch (error) {
      setStatus("error");
      setMessage(t("workspace.error", { error: formatUiError(error) }));
    }
  };

  const [query, setQuery] = createSignal("");
  const [hits, setHits] = createSignal<{ path: string; line?: number; text?: string }[] | null>(null);
  const runSearch = async () => {
    const q = query().trim();
    if (!q) {
      setHits(null);
      return;
    }
    try {
      const res = await request<{ hits?: { path: string; line?: number; text?: string }[] } | null>(
        "noxil.workspace.search",
        { query: q, limit: 50 },
      );
      setHits(res?.hits ?? []);
    } catch (error) {
      setStatus("error");
      setMessage(t("workspace.error", { error: formatUiError(error) }));
    }
  };

  const removeActive = async () => {
    const path = active();
    if (!path || !window.confirm(t("workspace.deleteConfirm", { path }))) return;
    try {
      await request("noxil.workspace.delete", { path });
      setActive(null);
      setDraft("");
      setSaved("");
      setEditorText("", "");
      await loadTree();
    } catch (error) {
      setStatus("error");
      setMessage(t("workspace.error", { error: formatUiError(error) }));
    }
  };

  const setEditorText = (name: string, content: string) => {
    if (!view) return;
    applying = true;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: content } });
    applying = false;
    void loadCodeLanguage(name).then((lang) => {
      view?.dispatch({ effects: language.reconfigure(lang ?? []) });
    });
  };

  const editorRef = (el: HTMLElement) => {
    view = new EditorView({
      parent: el,
      state: EditorState.create({
        doc: draft(),
        extensions: [
          lineNumbers(),
          highlightSpecialChars(),
          history(),
          syntaxHighlighting(classHighlighter),
          EditorView.lineWrapping,
          language.of([]),
          keymap.of([
            ...defaultKeymap,
            ...historyKeymap,
            { key: "Mod-s", preventDefault: true, run: () => (void save(), true) },
          ]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !applying) setDraft(update.state.doc.toString());
          }),
        ],
      }),
    });
    void loadTree();
    return () => {
      view?.destroy();
      view = null;
    };
  };

  createEffect(
    () => [connected(), agentId()] as const,
    () => {
      if (connected()) void loadTree();
      return undefined;
    },
  );

  const previewSrc = createMemo(() => {
    const name = active();
    if (!name || previewKind(name) === "none") return "";
    return previewDoc(name, draft());
  });
  const sessionKey = () => snapshot().sessionKey;

  return (
    <noxil-workspace-page>
      <section class="ws-pane ws-chat" aria-label={t("workspace.chat")}>
        <header class="ws-pane__head">
          <Icon name="messageSquare" />
          <b>{t("workspace.chat")}</b>
        </header>
        <div class="ws-chat__body">
          <Show when={sessionKey()} keyed>
            {(key) => (
              <ShellLayoutBoundary traits={{ pluginEmbed: true }}>
                <ChatPaneView
                  class="ws-chat__pane"
                  active
                  sessionKey={key}
                  agentId={normalizeAgentId(agentId())}
                  paneId="workspace"
                  presentationId={`workspace:${key}`}
                />
              </ShellLayoutBoundary>
            )}
          </Show>
        </div>
      </section>

      <section class="ws-main">
        <div class="ws-top">
          <aside class="ws-pane ws-tree" aria-label={t("workspace.files")}>
            <header class="ws-pane__head">
              <Icon name="folder" />
              <b>{t("workspace.files")}</b>
              <button class="ws-icon-btn" onClick={() => void createFile()} title={t("workspace.newFile")}>
                <Icon name="plus" />
              </button>
              <button class="ws-icon-btn ws-icon-btn--plain" onClick={() => void createFolder()} title={t("workspace.newFolder")}>
                <Icon name="folder" />
              </button>
              <button class="ws-icon-btn ws-icon-btn--plain" onClick={() => void loadTree()} title={t("workspace.refresh")}>
                <Icon name="refresh" />
              </button>
            </header>
            <Show when={!connected()}>
              <p class="ws-note">{t("workspace.offline")}</p>
            </Show>
            <Show when={connected() && loadingFiles() && entries().length === 0}>
              <p class="ws-note">{t("workspace.loadingFiles")}</p>
            </Show>
            <Show when={connected() && !loadingFiles() && entries().length === 0}>
              <p class="ws-note">{t("workspace.noFiles")}</p>
            </Show>
            <input
              class="ws-port__input ws-search"
              placeholder={t("workspace.searchPlaceholder")}
              value={query()}
              onInput={(e) => setQuery(e.currentTarget.value)}
              onKeyDown={(e) => e.key === "Enter" && void runSearch()}
            />
            <Show when={hits()}>
              <ul class="ws-tree__list ws-hits">
                <For each={hits()!} fallback={<li class="ws-note">{t("workspace.noMatches")}</li>}>
                  {(h) => (
                    <li>
                      <button class="ws-file" onClick={() => void open(h.path)}>
                        <span>{h.path}{h.line ? `:${h.line}` : ""}</span>
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
            <ul class="ws-tree__list">
              <For each={rows()}>
                {(f) => (
                  <li>
                    <button
                      class={{
                        "ws-file": true,
                        "ws-file--active": active() === f.path,
                      }}
                      style={{ "padding-inline-start": `${10 + f.depth * 14}px` }}
                      onClick={() =>
                        f.kind === "directory"
                          ? setCollapsed({ ...collapsed(), [f.path]: !collapsed()[f.path] })
                          : void open(f.path)
                      }
                    >
                      <Icon name={f.kind === "directory" ? "folder" : "fileText"} />
                      <span>{f.name}</span>
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </aside>

          <div class="ws-pane ws-editor">
            <header class="ws-pane__head">
              <Icon name="fileCode" />
              <b class="ws-tab">{active() ?? t("workspace.editor")}</b>
              <span class="ws-sp" />
              <span class={{ "ws-state": true, "ws-state--dirty": dirty() }}>
                {status() === "saving"
                  ? t("workspace.saving")
                  : dirty()
                    ? t("workspace.unsaved")
                    : active()
                      ? t("workspace.saved")
                      : ""}
              </span>
              <button class="ws-icon-btn ws-icon-btn--plain" disabled={!active()} onClick={() => void renameActive()} title={t("workspace.rename")}>
                <Icon name="edit" />
              </button>
              <button class="ws-icon-btn ws-icon-btn--plain" disabled={!active()} onClick={() => void removeActive()} title={t("workspace.delete")}>
                <Icon name="trash" />
              </button>
              <button class="ws-save" disabled={!dirty() || status() === "saving"} onClick={() => void save()}>
                {t("workspace.save")}
              </button>
            </header>
            <Show when={message()}>
              <p class="ws-msg" role={status() === "error" ? "alert" : "status"}>{message()}</p>
            </Show>
            <Show when={!active()}>
              <p class="ws-note">{t("workspace.pickFile")}</p>
            </Show>
            <div class="ws-cm" ref={editorRef} />
          </div>

        </div>

        <section class="ws-pane ws-term" aria-label={t("workspace.terminal")}>
          <header class="ws-pane__head">
            <Icon name="terminal" />
            <b>{t("workspace.terminal")}</b>
          </header>
          <Show
            when={terminalAvailable()}
            fallback={
              <div class="ws-term__off">
                <b>{t("workspace.terminalOff")}</b>
                <span>{t("workspace.terminalOffHint")}</span>
              </div>
            }
          >
            <TerminalPanelHost
              hidden={false}
              embedded
              fullscreen={false}
              mobile={false}
              page={false}
              routeTarget={null}
              client={snapshot().client}
              gatewayConnected={connected()}
              available
              agentId={normalizeAgentId(agentId())}
              basePath={context.basePath}
              themeMode={(theme.appliedPalette.read(), context.theme.resolvedMode)}
            />
          </Show>
        </section>
      </section>
      <section class="ws-pane ws-preview" aria-label={t("workspace.preview")}>
          <header class="ws-pane__head">
            <b>{t("workspace.preview")}</b>
            <span class="ws-url">
              <Icon name="eye" />
              {portal() ? `localhost:${portal()!.port}` : (active() ?? t("workspace.previewBuffer"))}
            </span>
            <span class={{ "ws-live": true, "ws-live--on": Boolean(portal() || previewSrc()) }}>
              <i />
              {portal() ? t("workspace.running") : previewSrc() ? t("workspace.live") : t("workspace.idle")}
            </span>
          </header>
          <div class="ws-port">
            <input
              class="ws-port__input"
              inputmode="numeric"
              placeholder={t("workspace.portPlaceholder")}
              value={port()}
              onInput={(e) => setPort(e.currentTarget.value)}
              onKeyDown={(e) => e.key === "Enter" && void openPortal()}
            />
            <Show
              when={portal()}
              fallback={
                <button class="ws-save" onClick={() => void openPortal()}>
                  {t("workspace.openPort")}
                </button>
              }
            >
              <button class="ws-save ws-save--ghost" onClick={() => void closePortal()}>
                {t("workspace.closePort")}
              </button>
            </Show>
          </div>
          <Show when={portalError()}>
            <p class="ws-msg" role="alert">{portalError()}</p>
          </Show>
          <Show
            when={portal()}
            fallback={
              <Show
                when={previewSrc()}
                fallback={<p class="ws-note">{active() ? t("workspace.previewText") : t("workspace.previewEmpty")}</p>}
              >
                <iframe class="ws-frame" title={t("workspace.preview")} sandbox="allow-scripts" srcdoc={previewSrc()} />
                <p class="ws-note ws-note--foot">{t("workspace.previewNote")}</p>
              </Show>
            }
          >
            <iframe
              class="ws-frame"
              title={t("workspace.preview")}
              src={portal()!.url}
              sandbox="allow-scripts allow-same-origin allow-forms"
            />
          </Show>
        </section>
    </noxil-workspace-page>
  );
}
