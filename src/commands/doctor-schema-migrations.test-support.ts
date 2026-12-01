import { createNoxilDatabaseMaintenanceScope } from "../state/noxil-state-db-async-lifecycle.js";

export async function withMaintenance<T>(run: () => Promise<T>) {
  const maintenance = createNoxilDatabaseMaintenanceScope({
    schemaMaintenance: true,
    assertOwnerCurrent: () => {},
  });
  try {
    return await maintenance.run(run);
  } finally {
    await maintenance.close();
  }
}
