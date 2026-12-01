import type { NoxilPluginApi } from "./plugin-api.types.js";
import type { NoxilPluginConfigSchema } from "./plugin-config-schema.types.js";
import type { PluginKind } from "./plugin-kind.types.js";
import type {
  NoxilPluginReloadRegistration,
  NoxilPluginSecurityAuditCollector,
} from "./plugin-registration.types.js";
import type { NoxilPluginNodeHostCommand } from "./types.node-host.js";

/** Module-level plugin definition loaded from a native plugin entry file. */
export type NoxilPluginDefinition = {
  id?: string;
  name?: string;
  description?: string;
  version?: string;
  /**
   * @deprecated Declare exclusive plugin kind in `noxil.plugin.json` via
   * manifest `kind`. Runtime-exported `kind` is kept as a compatibility
   * fallback for older plugins and may require loading plugin runtime on
   * metadata-only command paths.
   */
  kind?: PluginKind | PluginKind[];
  configSchema?: NoxilPluginConfigSchema;
  reload?: NoxilPluginReloadRegistration;
  nodeHostCommands?: NoxilPluginNodeHostCommand[];
  securityAuditCollectors?: NoxilPluginSecurityAuditCollector[];
  register?: (api: NoxilPluginApi) => void;
};

export type NoxilPluginModule = NoxilPluginDefinition | ((api: NoxilPluginApi) => void);
