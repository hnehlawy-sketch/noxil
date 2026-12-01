---
name: obsidian-vault-maintainer
description: Maintain an Obsidian-friendly memory wiki vault with wikilinks, frontmatter, and official Obsidian CLI awareness.
---

Use this skill when the memory-wiki vault render mode is `obsidian` or the user wants the wiki to play nicely with Obsidian.

- Start from `noxil wiki status` to confirm the vault mode and whether the official Obsidian CLI is available.
- Use `noxil wiki obsidian status` before shelling out, then prefer the dedicated helpers like `noxil wiki obsidian search`, `noxil wiki obsidian open`, `noxil wiki obsidian command`, and `noxil wiki obsidian daily`.
- Prefer `[[Wikilinks]]`, stable filenames, and frontmatter that works with Obsidian dashboards and Dataview-style queries.
- Keep generated sections repeatable so Obsidian users can safely add handwritten notes around them.
- If the official Obsidian CLI is enabled, check that it works before depending on it. Do not assume the app is installed, running, or configured.
- Pair renames with link repair.
