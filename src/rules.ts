import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const RULES_FILE = join(".agent", "corrections.md");
export const PENDING_FILE = join(".agent", "corrections.pending.json");

export interface Rule {
  id: string;
  text: string;
  when?: string;
  paths?: string;
  hits: number;
  violations: number;
  added: string;
}

type Line = string | Rule;

export interface RulesDoc {
  lines: Line[];
  nextId: number;
}

const HEADER = [
  "# Corrections",
  "",
  "Rules you approved with `corrections approve`. Injected into every session. Edit with `corrections edit`.",
  "",
];
const RULE_LINE =
  /^- \[(R\d+)\] (.*) \{((?:when|paths|hits|violations|added): [^{};]*(?:; (?:when|paths|hits|violations|added): [^{};]*)*)\}\s*$/;
const NEXT_ID = /^<!-- next-id: (\d+) -->$/;

export const isRule = (line: Line): line is Rule => typeof line !== "string";

export function parseRules(source: string): RulesDoc {
  const lines: Line[] = [];
  let nextId = 1;
  let highest = 0;
  for (const raw of source.replace(/\r\n/g, "\n").split("\n")) {
    const id = NEXT_ID.exec(raw);
    if (id) {
      nextId = Number(id[1]);
      continue;
    }
    const match = RULE_LINE.exec(raw);
    if (!match) {
      lines.push(raw);
      continue;
    }
    const meta: Record<string, string> = {};
    for (const part of (match[3] as string).split("; ")) {
      const at = part.indexOf(": ");
      meta[part.slice(0, at)] = part.slice(at + 2);
    }
    const rule: Rule = {
      id: match[1] as string,
      text: match[2] as string,
      hits: Number(meta.hits ?? 0) || 0,
      violations: Number(meta.violations ?? 0) || 0,
      added: meta.added ?? "",
    };
    if (meta.when) rule.when = meta.when;
    if (meta.paths) rule.paths = meta.paths;
    lines.push(rule);
    highest = Math.max(highest, Number(rule.id.slice(1)));
  }
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return { lines, nextId: Math.max(nextId, highest + 1) };
}

export function formatRule(rule: Rule): string {
  const meta = [
    rule.when ? `when: ${rule.when}` : "",
    rule.paths ? `paths: ${rule.paths}` : "",
    `hits: ${rule.hits}`,
    `violations: ${rule.violations}`,
    `added: ${rule.added}`,
  ].filter(Boolean);
  return `- [${rule.id}] ${rule.text} {${meta.join("; ")}}`;
}

export function serializeRules(doc: RulesDoc): string {
  const body = doc.lines.length === 0 ? [...HEADER] : doc.lines.map((l) => (isRule(l) ? formatRule(l) : l));
  const text = body.join("\n").replace(/\n+$/, "");
  return `${text}\n<!-- next-id: ${doc.nextId} -->\n`;
}

export function rulesOf(doc: RulesDoc): Rule[] {
  return doc.lines.filter(isRule);
}

export function atomicWrite(file: string, content: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  writeFileSync(temp, content);
  renameSync(temp, file);
}

export function loadRules(root: string): RulesDoc {
  const file = join(root, RULES_FILE);
  if (!existsSync(file)) return { lines: [...HEADER], nextId: 1 };
  return parseRules(readFileSync(file, "utf8"));
}

export function saveRules(root: string, doc: RulesDoc): void {
  atomicWrite(join(root, RULES_FILE), serializeRules(doc));
}

/** Rule text and scopes must survive the one-line format. */
export function checkRuleInput(text: string, when?: string, paths?: string): string | null {
  if (text.trim() === "") return "the rule text is empty";
  if (text.length > 300)
    return "the rule is longer than 300 characters; make it one short imperative sentence";
  for (const [name, value] of [
    ["when", when],
    ["paths", paths],
  ] as const) {
    if (value !== undefined && /[;{}\n]/.test(value)) return `--${name} cannot contain ; { } or a newline`;
  }
  return null;
}

export function cleanText(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .replace(/^[-*]\s+/, "")
    .trim();
}
