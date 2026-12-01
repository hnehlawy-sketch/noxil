import { closeNoxilStateDatabaseForTest } from "noxil/plugin-sdk/channel-ingress-test-runtime";
import { closeNoxilStateDatabaseAsync } from "noxil/plugin-sdk/sqlite-runtime-testing";
import { botOpenIds } from "./monitor.state.js";

export async function cleanupFeishuMonitorStateForTests(): Promise<void> {
  botOpenIds.clear();
  await closeNoxilStateDatabaseAsync();
  closeNoxilStateDatabaseForTest();
}
