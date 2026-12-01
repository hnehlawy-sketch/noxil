import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type NoxilConnectionState = {
  id: string;
  status: "connected" | "error";
  verifiedAt: string;
  detail?: string;
  extra?: Record<string, string>;
};

type StateFile = { connections: NoxilConnectionState[] };

/** Per-scope connection states (which connectors are live). Tokens themselves stay in the key manager. */
export function openConnectorState(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
  const fileFor = (scope: string) => path.join(dir, `${createHash("sha256").update(scope).digest("hex").slice(0, 24)}.json`);
  const load = (scope: string): NoxilConnectionState[] => {
    try {
      const p = JSON.parse(fs.readFileSync(fileFor(scope), "utf8")) as StateFile;
      return Array.isArray(p.connections) ? p.connections : [];
    } catch {
      return [];
    }
  };
  const save = (scope: string, connections: NoxilConnectionState[]) => {
    const f = fileFor(scope);
    const tmp = `${f}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ connections }));
    fs.renameSync(tmp, f);
  };
  return {
    set(scope: string, state: NoxilConnectionState): void {
      const list = load(scope).filter((c) => c.id !== state.id);
      list.push(state);
      save(scope, list);
    },
    remove(scope: string, id: string): boolean {
      const list = load(scope);
      const kept = list.filter((c) => c.id !== id);
      if (kept.length === list.length) return false;
      save(scope, kept);
      return true;
    },
    get(scope: string, id: string): NoxilConnectionState | null {
      return load(scope).find((c) => c.id === id) ?? null;
    },
    all(scope: string): NoxilConnectionState[] {
      return load(scope);
    },
  };
}

export type NoxilConnectorState = ReturnType<typeof openConnectorState>;
