import fs from "node:fs";
import path from "node:path";

/** Chat channel wiring (46578589: Telegram first-class and only). The desktop app launches the gateway
 *  with env from this file: telegram.enabled + its key id -> TELEGRAM_BOT_TOKEN at spawn time.
 *  The token itself never lives here — only which key-manager id to resolve. */
export type ChannelWiring = { enabled: boolean; keyProvider: string | null; enabledAt?: string };

type ChannelsFile = { telegram?: ChannelWiring };

export function openChannelsStore(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "channels.json");
  const load = (): ChannelsFile => {
    try {
      return JSON.parse(fs.readFileSync(file, "utf8")) as ChannelsFile;
    } catch { return {}; }
  };
  const save = (data: ChannelsFile) => {
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, file);
  };
  return {
    get(channel: "telegram"): ChannelWiring {
      return load()[channel] ?? { enabled: false, keyProvider: null };
    },
    enable(channel: "telegram", keyProvider: string): ChannelWiring {
      const data = load();
      data[channel] = { enabled: true, keyProvider, enabledAt: new Date().toISOString() };
      save(data);
      return data[channel]!;
    },
    disable(channel: "telegram"): void {
      const data = load();
      data[channel] = { enabled: false, keyProvider: data[channel]?.keyProvider ?? null };
      save(data);
    },
  };
}

export type NoxilChannelsStore = ReturnType<typeof openChannelsStore>;
