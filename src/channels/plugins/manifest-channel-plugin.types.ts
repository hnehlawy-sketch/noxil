import type { NoxilConfig } from "../../config/types.noxil.js";
import type { ChannelConfigSchema } from "./types.config.js";

type ManifestChannelAccount = {
  accountId: string;
  name?: string;
  config: Record<string, unknown>;
};

/** Metadata adapters expose account inspection without loading channel runtime contracts. */
export type ManifestChannelPlugin = {
  id: string;
  meta: {
    id: string;
    label: string;
    selectionLabel: string;
    detailLabel?: string;
    systemImage?: string;
    docsPath: string;
    blurb: string;
    preferOver?: readonly string[];
  };
  capabilities: { chatTypes: ["direct"] };
  commands?: {
    nativeCommandsAutoEnabled?: boolean;
    nativeSkillsAutoEnabled?: boolean;
  };
  configSchema?: ChannelConfigSchema;
  config: {
    listAccountIds: (cfg: NoxilConfig) => string[];
    defaultAccountId: (cfg: NoxilConfig) => string;
    resolveAccount: (cfg: NoxilConfig, accountId?: string | null) => ManifestChannelAccount;
    isEnabled: (account: ManifestChannelAccount, cfg: NoxilConfig) => boolean;
    isConfigured: (account: ManifestChannelAccount, cfg: NoxilConfig) => boolean;
    hasConfiguredState: (params: { cfg: NoxilConfig; env?: NodeJS.ProcessEnv }) => boolean;
  };
};
