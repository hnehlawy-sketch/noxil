/** Whether a plugin harness constructs Noxil tools inside its runtime. */
export function agentHarnessBuildsNoxilTools(harnessId: string): boolean {
  return harnessId === "codex" || harnessId === "copilot";
}

export function agentHarnessExposesNoxilTools(harnessId: string): boolean {
  return harnessId === "noxil" || agentHarnessBuildsNoxilTools(harnessId);
}
