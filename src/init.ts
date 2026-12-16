import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type Agent, hookConfig, settingsFile } from "./agents.ts";
import { loadRules, RULES_FILE, saveRules } from "./rules.ts";

type Json = Record<string, unknown>;
type Group = { hooks?: { command?: string }[] };

const isOurs = (group: Group): boolean =>
  (group.hooks ?? []).some((h) =>
    /\bhook (?:claude|codex|gemini) (?:session-start|prompt|pre-tool)\b/.test(h.command ?? ""),
  );

/** Settings with our hooks merged in. Other hooks and keys stay; our old entries are replaced. */
export function mergeSettings(existing: string | null, agent: Agent, prefix: string): string {
  let data: Json = {};
  if (existing !== null && existing.trim() !== "") {
    try {
      data = JSON.parse(existing) as Json;
    } catch (error) {
      throw new Error(`settings file is not plain JSON (${(error as Error).message}); add the hooks by hand`);
    }
  }
  const hooks = (
    typeof data.hooks === "object" && data.hooks !== null && !Array.isArray(data.hooks) ? data.hooks : {}
  ) as Record<string, Group[]>;
  for (const [event, groups] of Object.entries(hookConfig(agent, prefix))) {
    hooks[event] = [...(hooks[event] ?? []).filter((g) => !isOurs(g)), ...groups];
  }
  data.hooks = hooks;
  return `${JSON.stringify(data, null, 2)}\n`;
}

export interface InitPlan {
  file: string;
  before: string | null;
  after: string;
}

export function planInit(root: string, agent: Agent, prefix: string): InitPlan {
  const file = join(root, settingsFile(agent));
  const before = existsSync(file) ? readFileSync(file, "utf8") : null;
  return { file, before, after: mergeSettings(before, agent, prefix) };
}

const SLASH = `---
description: List pending correction rules and how to approve them
allowed-tools: Bash(corrections pending:*)
---

Pending rules:

!\`corrections pending\`

Tell the user to approve with \`corrections approve <id>\` in their own terminal. Do not run approve yourself.
`;

export function applyInit(root: string, agent: Agent, plan: InitPlan): string[] {
  const done: string[] = [];
  mkdirSync(dirname(plan.file), { recursive: true });
  if (plan.before !== null) {
    copyFileSync(plan.file, `${plan.file}.bak`);
    done.push(`backup ${plan.file}.bak`);
  }
  writeFileSync(plan.file, plan.after);
  done.push(`wrote ${plan.file}`);
  if (!existsSync(join(root, RULES_FILE))) {
    saveRules(root, loadRules(root));
    done.push(`created ${join(root, RULES_FILE)}`);
  }
  if (agent === "claude") {
    const command = join(root, ".claude", "commands", "corrections.md");
    if (!existsSync(command)) {
      mkdirSync(dirname(command), { recursive: true });
      writeFileSync(command, SLASH);
      done.push(`wrote ${command}`);
    }
  }
  return done;
}
