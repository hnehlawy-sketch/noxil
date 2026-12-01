import type { NoxilConfig } from "../../config/types.js";

export type DirectoryConfigParams = {
  cfg: NoxilConfig;
  accountId?: string | null;
  query?: string | null;
  limit?: number | null;
};
