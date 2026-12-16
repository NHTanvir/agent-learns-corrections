import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Rule } from "./rules.ts";

export const START = "<!-- agent-learns-corrections:start -->";
export const END = "<!-- agent-learns-corrections:end -->";

export function managedBlock(rules: Rule[]): string {
  const body =
    rules.length === 0
      ? ["_No approved rules yet._"]
      : rules.map((r) => `- ${r.text}${r.when ? ` (when ${r.when})` : r.paths ? ` (paths ${r.paths})` : ""}`);
  return [START, "## Rules approved by the user", "", ...body, END].join("\n");
}

/** Insert or replace the managed block; everything outside the markers is kept byte for byte. */
export function plan(
  root: string,
  target: string,
  rules: Rule[],
): { file: string; before: string | null; after: string } {
  const file = join(root, target);
  const before = existsSync(file) ? readFileSync(file, "utf8") : null;
  const block = managedBlock(rules);
  let after: string;
  if (before === null) after = `${block}\n`;
  else {
    const from = before.indexOf(START);
    const to = before.indexOf(END);
    if (from !== -1 && to > from) after = before.slice(0, from) + block + before.slice(to + END.length);
    else after = `${before}${before.endsWith("\n") ? "\n" : "\n\n"}${block}\n`;
  }
  return { file, before, after };
}
