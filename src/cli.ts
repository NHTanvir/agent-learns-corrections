import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { AGENTS, type Agent, EVENTS, type HookEvent } from "./agents.ts";
import { diff } from "./diff.ts";
import { plan as exportPlan } from "./export.ts";
import { runHook } from "./hook.ts";
import { applyInit, planInit } from "./init.ts";
import { loadPending, savePending } from "./pending.ts";
import { redact } from "./redact.ts";
import { findRoot } from "./root.ts";
import { checkRuleInput, cleanText, loadRules, type Rule, rulesOf, saveRules } from "./rules.ts";
import { jaccard } from "./similar.ts";

export interface Io {
  out(text: string): void;
  err(text: string): void;
  cwd: string;
  readStdin(): string;
}

export const COMMANDS: [string, string][] = [
  [
    'propose "<rule>" [--when W] [--paths G] [--from TEXT]',
    "Draft a rule; it stays pending until the user approves it",
  ],
  ["pending", "List rules waiting for approval"],
  ["approve <id>", "Activate a pending rule (user only; agents are blocked)"],
  ["reject <id>", "Discard a pending rule"],
  ["list", "List approved rules with hit and violation counts"],
  ['edit <Rn> "<text>" [--when W] [--paths G]', "Change an approved rule"],
  ["remove <Rn>", "Delete an approved rule"],
  ["export --to <file> [--yes]", "Write a managed block of rules into AGENTS.md, CLAUDE.md or GEMINI.md"],
  [
    "init --agent <claude|codex|gemini> [--yes]",
    "Install the hooks (diff first, backup of existing settings)",
  ],
  ["hook <agent> <event>", "Hook entry point; reads JSON on stdin (used by the agent)"],
];

class UsageError extends Error {}

const OPTIONS = {
  root: { type: "string" },
  when: { type: "string" },
  paths: { type: "string" },
  from: { type: "string" },
  to: { type: "string" },
  agent: { type: "string" },
  command: { type: "string" },
  yes: { type: "boolean" },
  help: { type: "boolean", short: "h" },
} as const;

const today = (): string => new Date().toISOString().slice(0, 10);

export function help(): string {
  return [
    "Usage: corrections <command>",
    "",
    ...COMMANDS.map(([u, d]) => `  ${u.padEnd(52)} ${d}`),
    "",
    "Exit codes: 0 ok, 1 not found or duplicate, 2 usage",
  ].join("\n");
}

export async function main(argv: string[], io: Io): Promise<number> {
  try {
    return run(argv, io);
  } catch (error) {
    if (
      error instanceof UsageError ||
      (error as NodeJS.ErrnoException).code === "ERR_PARSE_ARGS_UNKNOWN_OPTION"
    ) {
      io.err(`error: ${(error as Error).message}`);
      return 2;
    }
    io.err(`error: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
}

function pendingId(raw: string): string {
  return /^p?\d+$/.test(raw) ? `p${raw.replace(/^p/, "")}` : raw;
}
function ruleId(raw: string): string {
  return /^R?\d+$/i.test(raw) ? `R${raw.replace(/^R/i, "")}` : raw;
}

function run(argv: string[], io: Io): number {
  const { values, positionals } = parseArgs({
    args: argv,
    options: OPTIONS,
    allowPositionals: true,
    strict: true,
  });
  const [command, ...rest] = positionals;
  if (values.help || !command) {
    io.out(help());
    return command || values.help ? 0 : 2;
  }
  const root = values.root ?? findRoot(io.cwd);
  const arg = (what: string): string => {
    if (rest.length !== 1 || !rest[0])
      throw new UsageError(`usage: corrections ${command} needs one ${what}`);
    return rest[0];
  };

  switch (command) {
    case "propose": {
      const text = cleanText(redact(arg("rule text")));
      const problem = checkRuleInput(text, values.when, values.paths);
      if (problem) throw new UsageError(problem);
      const doc = loadRules(root);
      const same = rulesOf(doc).find((r) => jaccard(r.text, text) >= 0.5);
      if (same) {
        io.err(`duplicate: already approved as ${same.id} "${same.text}"`);
        return 1;
      }
      const pending = loadPending(root);
      const dup = pending.items.find((p) => jaccard(p.rule, text) >= 0.5);
      if (dup) {
        io.err(`duplicate: already pending as ${dup.id} "${dup.rule}"`);
        return 1;
      }
      const id = `p${pending.next}`;
      pending.items.push({
        id,
        rule: text,
        when: values.when ?? null,
        paths: values.paths ?? null,
        fromPrompt: redact(values.from ?? "").slice(0, 200),
        proposedAt: new Date().toISOString(),
      });
      savePending(root, pending.items, pending.next + 1);
      io.out(`pending ${id}: ${text}`);
      io.out(
        `This rule is NOT active. The user approves it in their own terminal: corrections approve ${id}`,
      );
      return 0;
    }
    case "pending": {
      const { items } = loadPending(root);
      if (items.length === 0) {
        io.out("no pending rules");
        return 0;
      }
      for (const p of items)
        io.out(
          `${p.id}  ${p.rule}${p.when ? `  [when ${p.when}]` : ""}${p.paths ? `  [paths ${p.paths}]` : ""}${p.fromPrompt ? `  (from: ${p.fromPrompt})` : ""}`,
        );
      io.out(`Approve with: corrections approve <id>   Reject with: corrections reject <id>`);
      return 0;
    }
    case "approve": {
      const id = pendingId(arg("id"));
      const pending = loadPending(root);
      const item = pending.items.find((p) => p.id === id);
      if (!item) {
        io.err(`no pending rule ${id}`);
        return 1;
      }
      const doc = loadRules(root);
      const rule: Rule = { id: `R${doc.nextId}`, text: item.rule, hits: 0, violations: 0, added: today() };
      if (item.when) rule.when = item.when;
      if (item.paths) rule.paths = item.paths;
      doc.lines.push(rule);
      doc.nextId += 1;
      saveRules(root, doc);
      savePending(
        root,
        pending.items.filter((p) => p.id !== id),
        pending.next,
      );
      io.out(`approved ${rule.id}: ${rule.text}`);
      return 0;
    }
    case "reject": {
      const id = pendingId(arg("id"));
      const pending = loadPending(root);
      if (!pending.items.some((p) => p.id === id)) {
        io.err(`no pending rule ${id}`);
        return 1;
      }
      savePending(
        root,
        pending.items.filter((p) => p.id !== id),
        pending.next,
      );
      io.out(`rejected ${id}`);
      return 0;
    }
    case "list": {
      const rules = rulesOf(loadRules(root));
      if (rules.length === 0) {
        io.out("no approved rules");
        return 0;
      }
      for (const r of rules)
        io.out(
          `${r.id}  ${r.text}  (hits ${r.hits}, broken ${r.violations}×${r.when ? `, when ${r.when}` : ""}${r.paths ? `, paths ${r.paths}` : ""})`,
        );
      return 0;
    }
    case "edit": {
      if (rest.length !== 2) throw new UsageError('usage: corrections edit <Rn> "<text>"');
      const doc = loadRules(root);
      const rule = rulesOf(doc).find((r) => r.id === ruleId(rest[0] as string));
      if (!rule) {
        io.err(`no rule ${rest[0]}`);
        return 1;
      }
      const text = cleanText(redact(rest[1] as string));
      const when = values.when ?? rule.when;
      const paths = values.paths ?? rule.paths;
      const problem = checkRuleInput(text, when, paths);
      if (problem) throw new UsageError(problem);
      rule.text = text;
      rule.when = when;
      rule.paths = paths;
      saveRules(root, doc);
      io.out(`edited ${rule.id}`);
      return 0;
    }
    case "remove": {
      const id = ruleId(arg("rule id"));
      const doc = loadRules(root);
      const index = doc.lines.findIndex((l) => typeof l !== "string" && l.id === id);
      if (index === -1) {
        io.err(`no rule ${id}`);
        return 1;
      }
      doc.lines.splice(index, 1);
      saveRules(root, doc);
      io.out(`removed ${id}`);
      return 0;
    }
    case "export": {
      const target = values.to;
      if (!target || !/(?:AGENTS|CLAUDE|GEMINI)\.md$/.test(target))
        throw new UsageError("export needs --to AGENTS.md, CLAUDE.md or GEMINI.md");
      const p = exportPlan(root, target, rulesOf(loadRules(root)));
      if (p.before === p.after) {
        io.out(`${p.file}: already up to date`);
        return 0;
      }
      io.out(diff(p.before, p.after, p.file));
      if (!values.yes) {
        io.out("\nNothing written. Run again with --yes to apply.");
        return 0;
      }
      writeFileSync(p.file, p.after);
      io.out(`\nwrote ${p.file}`);
      return 0;
    }
    case "init": {
      const agent = values.agent as Agent | undefined;
      if (!agent || !AGENTS.includes(agent)) throw new UsageError(`init needs --agent ${AGENTS.join("|")}`);
      const p = planInit(root, agent, values.command ?? "corrections");
      if (p.before === p.after) {
        io.out(`${p.file}: hooks already installed`);
        return 0;
      }
      io.out(diff(p.before, p.after, p.file));
      if (!values.yes) {
        io.out("\nNothing written. Run again with --yes to apply (an existing file is backed up to .bak).");
        return 0;
      }
      for (const line of applyInit(root, agent, p)) io.out(line);
      if (agent === "codex")
        io.out("Codex asks you to trust new hooks the first time; approve them in Codex.");
      return 0;
    }
    case "hook": {
      const [agent, event] = rest;
      if (!AGENTS.includes(agent as Agent) || !EVENTS.includes(event as HookEvent))
        throw new UsageError(`usage: corrections hook <${AGENTS.join("|")}> <${EVENTS.join("|")}>`);
      try {
        const out = runHook(agent as Agent, event as HookEvent, io.readStdin(), io.cwd);
        if (out) io.out(out);
      } catch (error) {
        io.err(`corrections hook: ${(error as Error).message}`);
      }
      return 0;
    }
    default:
      throw new UsageError(`unknown command "${command}". Run corrections --help`);
  }
}
