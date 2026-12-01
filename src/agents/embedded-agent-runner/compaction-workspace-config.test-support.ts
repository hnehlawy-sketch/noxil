import type { NoxilConfig } from "../../config/types.noxil.js";

export function createWorkspaceCompactionConfig(): NoxilConfig {
  return {
    agents: {
      defaults: {
        compaction: {
          mode: "safeguard",
          postCompactionSections: ["Compaction fixture"],
          recentTurnsPreserve: 0,
          qualityGuard: { enabled: false },
        },
      },
    },
  };
}
