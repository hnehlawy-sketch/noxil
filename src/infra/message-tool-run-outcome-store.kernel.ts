import type { Insertable } from "kysely";
import type { DB as NoxilAgentKyselyDatabase } from "../state/noxil-agent-db.generated.js";

export type MessageToolRunOutcomeInsert = Insertable<
  NoxilAgentKyselyDatabase["message_tool_run_outcomes"]
>;
