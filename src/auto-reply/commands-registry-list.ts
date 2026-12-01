import { isCommandFlagEnabled } from "../config/commands.flags.js";
import type { NoxilConfig } from "../config/types.noxil.js";
import type { SkillCommandSpec } from "../skills/types.js";
import { getChatCommands } from "./commands-registry.data.js";
import type { ChatCommandDefinition } from "./commands-registry.types.js";

export function listChatCommands(params?: {
  skillCommands?: SkillCommandSpec[];
}): ChatCommandDefinition[] {
  const commands = [...getChatCommands()];
  for (const spec of params?.skillCommands ?? []) {
    const command: ChatCommandDefinition = {
      key: `skill:${spec.skillName}`,
      nativeName: spec.name,
      description: spec.description,
      textAliases: [`/${spec.name}`],
      acceptsArgs: true,
      argsParsing: "none",
      scope: "both",
      category: "tools",
    };
    if (spec.descriptionLocalizations) {
      command.descriptionLocalizations = spec.descriptionLocalizations;
    }
    commands.push(command);
  }
  return commands;
}

/** Applies config feature flags to command keys that can be operator-disabled. */
export function isCommandEnabled(cfg: NoxilConfig, commandKey: string): boolean {
  return commandKey === "config" ||
    commandKey === "mcp" ||
    commandKey === "plugins" ||
    commandKey === "debug" ||
    commandKey === "bash"
    ? isCommandFlagEnabled(cfg, commandKey)
    : true;
}

export function listChatCommandsForConfig(
  cfg: NoxilConfig,
  params?: { skillCommands?: SkillCommandSpec[] },
): ChatCommandDefinition[] {
  return listChatCommands(params).filter((command) => isCommandEnabled(cfg, command.key));
}
