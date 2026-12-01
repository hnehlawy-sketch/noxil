import { executeExistingNoxilStateRead } from "../state/noxil-state-db-readonly.js";
import type { NoxilStateDatabaseOptions } from "../state/noxil-state-db.js";
import type { NoxilStateReadOptions } from "../state/noxil-state-read.types.js";
import type { TemplateInventory } from "./inventory-read.kernel.js";

export async function readTemplateInventory(
  options: NoxilStateDatabaseOptions = {},
  readOptions?: NoxilStateReadOptions,
): Promise<TemplateInventory> {
  const reply = await executeExistingNoxilStateRead(
    options,
    { type: "templates.inventory" },
    readOptions,
  );
  if (!reply) {
    return { installs: [], packages: [], workspaceFiles: [], mcpServers: [], cronJobs: [] };
  }
  return reply.inventory;
}
