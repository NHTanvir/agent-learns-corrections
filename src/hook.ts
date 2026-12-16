import { type Agent, type HookEvent, injectsAt, output, parseInput, toolFile } from "./agents.ts";
import { detect, loadExtraSignals } from "./detect.ts";
import { guard } from "./guard.ts";
import { scopedBlock, sessionBlock } from "./inject.ts";
import { findRoot } from "./root.ts";
import { loadRules, rulesOf, saveRules } from "./rules.ts";
import { coverage } from "./similar.ts";

const PROPOSE =
  'The user corrected you. If this is a lasting preference (not a one-off for this task), draft ONE short imperative rule and run: corrections propose "<rule>" [--when "Tool(glob)"] [--paths "glob"]. The rule stays pending until the user approves it; you cannot approve it. Never put secrets in a rule.';

/** Run one hook invocation: stdin JSON in, stdout JSON (or null) out. Never throws into the agent. */
export function runHook(agent: Agent, event: HookEvent, stdin: string, fallbackCwd: string): string | null {
  const input = parseInput(agent, stdin);
  const root = findRoot(input.cwd ?? fallbackCwd);

  if (event === "session-start") {
    if (!injectsAt(agent, input.source)) return null;
    const doc = loadRules(root);
    const block = sessionBlock(rulesOf(doc), agent === "gemini");
    if (block.ids.length === 0) return null;
    for (const rule of rulesOf(doc)) if (block.ids.includes(rule.id)) rule.hits += 1;
    saveRules(root, doc);
    return output(agent, event, { context: block.text });
  }

  if (event === "prompt") {
    const prompt = input.prompt ?? "";
    if (!detect(prompt, loadExtraSignals(root)).isCorrection) return null;
    const doc = loadRules(root);
    const broken = rulesOf(doc).filter((r) => {
      const c = coverage(r.text, prompt);
      return c.shared >= 2 && c.ratio >= 0.5;
    });
    if (broken.length === 0) return output(agent, event, { context: PROPOSE });
    for (const rule of broken) rule.violations += 1;
    saveRules(root, doc);
    const lines = broken.map((r) => `Rule ${r.id} was broken again (${r.violations}×): ${r.text}`);
    return output(agent, event, {
      context: `${lines.join("\n")}\nFollow it. It is already an approved rule, so do not propose it again.`,
    });
  }

  const verdict = guard(input.tool, input.input);
  if (verdict.deny) return output(agent, event, { deny: verdict.reason });
  if (agent === "gemini") return null;
  const doc = loadRules(root);
  const command = typeof input.input.command === "string" ? input.input.command : undefined;
  const file = toolFile(input.input);
  const block = scopedBlock(rulesOf(doc), {
    tool: input.tool,
    command,
    filePath: file ? relativeTo(root, file) : undefined,
  });
  if (block.ids.length === 0) return null;
  for (const rule of rulesOf(doc)) if (block.ids.includes(rule.id)) rule.hits += 1;
  saveRules(root, doc);
  return output(agent, event, { context: block.text });
}

function relativeTo(root: string, file: string): string {
  const normal = file.replaceAll("\\", "/");
  const base = root.replaceAll("\\", "/").replace(/\/$/, "");
  return normal.startsWith(`${base}/`) ? normal.slice(base.length + 1) : normal;
}
