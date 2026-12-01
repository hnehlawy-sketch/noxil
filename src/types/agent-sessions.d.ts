// Declares extension points for agent session type augmentation.
export type NoxilAgentSessionSkillSourceAugmentation = never;

declare module "noxil/plugin-sdk/agent-sessions" {
  interface Skill {
    // Noxil relies on the source identifier returned by skill loaders.
    source: string;
  }
}
