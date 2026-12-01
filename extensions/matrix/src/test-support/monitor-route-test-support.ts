// Matrix plugin module implements monitor route test support behavior.
export {
  registerSessionBindingAdapter,
  testing,
} from "noxil/plugin-sdk/session-binding-runtime";
export { resolveAgentRoute } from "noxil/plugin-sdk/routing";
export {
  createTestRegistry,
  setActivePluginRegistry,
} from "noxil/plugin-sdk/plugin-test-runtime";
export type { NoxilConfig } from "noxil/plugin-sdk/config-contracts";
