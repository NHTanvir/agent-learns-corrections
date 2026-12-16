import { PENDING_FILE, RULES_FILE } from "./rules.ts";

const PROTECTED = [RULES_FILE, PENDING_FILE].flatMap((p) => [p, p.replaceAll("\\", "/")]);
const NAMES = ["corrections.md", "corrections.pending.json", "corrections.patterns.json"];
const READ_TOOLS = new Set([
  "Read",
  "Grep",
  "Glob",
  "LS",
  "read_file",
  "list_directory",
  "glob",
  "search_file_content",
  "grep_search",
]);
const READ_ONLY = new Set([
  "cat",
  "less",
  "more",
  "head",
  "tail",
  "grep",
  "rg",
  "wc",
  "ls",
  "diff",
  "stat",
  "file",
  "bat",
  "type",
  "echo",
  "printf",
]);
const CLI =
  /(?:^|[\s/\\"'`(;&|=])(?:corrections(?:\.js)?|agent-learns-corrections)(?:\s+-{1,2}\S+)*\s+(approve|reject|edit|remove|init|export)\b/;

export interface Verdict {
  deny: boolean;
  reason?: string;
}

const ALLOW: Verdict = { deny: false };

const deny = (what: string): Verdict => ({
  deny: true,
  reason: `${what} is for the user only. Rules need the user's approval: ask them to run it in their own terminal (see \`corrections pending\`).`,
});

function segments(command: string): string[] {
  return command
    .split(/&&|\|\||;|\||\n|\$\(|`/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function mentionsProtected(text: string): boolean {
  return PROTECTED.some((p) => text.includes(p)) || NAMES.some((n) => text.includes(n));
}

function bashVerdict(command: string): Verdict {
  const flat = command.replace(/["'`]/g, " ");
  const cli = CLI.exec(` ${command} `) ?? CLI.exec(` ${flat} `);
  if (cli) return deny(`\`corrections ${cli[1]}\``);
  for (const segment of segments(flat)) {
    if (!mentionsProtected(segment)) continue;
    const words = segment.split(/\s+/).filter((w) => !/^\w+=/.test(w));
    const first = (words[0] ?? "").split(/[/\\]/).pop() ?? "";
    const readOnly = READ_ONLY.has(first) && !/>/.test(segment);
    const gitRead = first === "git" && /^(?:diff|log|show|status|blame)$/.test(words[1] ?? "");
    const sedRead = first === "sed" && !/\s-\S*i/.test(segment);
    if (!(readOnly || gitRead || sedRead)) return deny("Changing the corrections files");
  }
  return ALLOW;
}

/** Deny an agent that tries to approve its own rules or edit the rules files. A guardrail, not a sandbox. */
export function guard(tool: string, input: Record<string, unknown>): Verdict {
  if (tool === "Bash") return bashVerdict(String(input.command ?? ""));
  if (READ_TOOLS.has(tool)) return ALLOW;
  return mentionsProtected(JSON.stringify(input)) ? deny("Editing the corrections files") : ALLOW;
}
