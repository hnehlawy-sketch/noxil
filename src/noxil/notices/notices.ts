import fs from "node:fs";
import path from "node:path";

export type NoxilNotice = { id: string; text: string; createdAt: number; dismissedAt?: number };

export const LEGACY_STATE_COPY_NOTICE_ID = "legacy-state-copy";

/** One-time notices kept in `<state dir>/notices.json`. An id is added once; a dismissed notice stays dismissed. */
export function openNoxilNotices(stateDir: string, now: () => number = Date.now) {
  const file = path.join(stateDir, "notices.json");
  const load = (): NoxilNotice[] => {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
      return Array.isArray(parsed) ? (parsed as NoxilNotice[]) : [];
    } catch {
      return [];
    }
  };
  const save = (list: NoxilNotice[]) => {
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(list));
    fs.renameSync(`${file}.tmp`, file);
  };
  return {
    /** Adds the notice only if this id was never added (so dismissal sticks). Returns whether it was added. */
    add(id: string, text: string): boolean {
      const list = load();
      if (list.some((n) => n.id === id)) return false;
      save([...list, { id, text, createdAt: now() }]);
      return true;
    },
    list(): Array<{ id: string; text: string }> {
      return load()
        .filter((n) => n.dismissedAt === undefined)
        .map(({ id, text }) => ({ id, text }));
    },
    dismiss(id: string): boolean {
      const list = load();
      const hit = list.find((n) => n.id === id);
      if (!hit) return false;
      if (hit.dismissedAt === undefined) {
        hit.dismissedAt = now();
        save(list);
      }
      return true;
    },
  };
}

export type NoxilNotices = ReturnType<typeof openNoxilNotices>;
