import type { Selectable } from "kysely";
import type { DB as NoxilStateKyselyDatabase } from "../../../state/noxil-state-db.generated.js";

export type SubagentRunSqliteRow = Selectable<NoxilStateKyselyDatabase["subagent_runs"]>;
