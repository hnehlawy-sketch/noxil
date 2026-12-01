import { backupGitCreateCommand } from "../commands/backup-git.js";
import { defaultRuntime } from "../runtime.js";
import { closeNoxilAgentDatabasesAsync } from "../state/noxil-agent-db.js";
import { closeNoxilStateDatabaseAsync } from "../state/noxil-state-db.js";

try {
  const agentId = process.argv[3];
  await backupGitCreateCommand(defaultRuntime, {
    repository: process.argv[2],
    ...(agentId ? { agents: [agentId] } : { all: true }),
    json: true,
  });
} finally {
  await closeNoxilAgentDatabasesAsync();
  await closeNoxilStateDatabaseAsync();
}
