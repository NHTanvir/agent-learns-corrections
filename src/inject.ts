import type { Rule } from "./rules.ts";

export const SESSION_CAP_BYTES = 3072;

export const priority = (rule: Rule): number => rule.violations * 3 + rule.hits;

const byPriority = (a: Rule, b: Rule): number =>
  priority(b) - priority(a) || Number(a.id.slice(1)) - Number(b.id.slice(1));

function line(rule: Rule, withScope: boolean): string {
  const scope =
    withScope && (rule.when || rule.paths)
      ? ` [${rule.when ? `when ${rule.when}` : `paths ${rule.paths}`}]`
      : "";
  const broken = rule.violations > 0 ? ` (broken ${rule.violations}×)` : "";
  return `${rule.id} ${rule.text}${scope}${broken}`;
}

/** Unscoped rules (or all rules when the agent cannot inject before a tool), highest priority first, within the byte cap. */
export function sessionBlock(
  rules: Rule[],
  includeScoped = false,
  cap = SESSION_CAP_BYTES,
): { text: string; ids: string[] } {
  const pool = rules.filter((r) => includeScoped || (!r.when && !r.paths)).sort(byPriority);
  const ids: string[] = [];
  const lines: string[] = [];
  const wrap = (n: number, body: string[]): string =>
    `<user-rules count="${n}">\n${body.join("\n")}\n</user-rules>`;
  for (const rule of pool) {
    const next = [...lines, line(rule, includeScoped)];
    if (Buffer.byteLength(wrap(next.length, next)) > cap) break;
    lines.push(line(rule, includeScoped));
    ids.push(rule.id);
  }
  return { text: ids.length === 0 ? "" : wrap(ids.length, lines), ids };
}

function glob(pattern: string, anything: boolean): RegExp {
  let source = "";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern.charAt(i);
    if (c === "*") {
      if (pattern.charAt(i + 1) === "*") {
        source += ".*";
        i += 1;
      } else source += anything ? ".*" : "[^/]*";
    } else if (c === "?") source += anything ? "." : "[^/]";
    else source += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${source}$`);
}

export interface ToolCall {
  tool: string;
  command?: string;
  filePath?: string;
}

/** `when` is `Tool(glob)` on the command or file path; `paths` is a path glob. */
export function matchesScope(rule: Rule, call: ToolCall): boolean {
  if (rule.when) {
    const m = /^([A-Za-z_*|]+)\((.*)\)$/.exec(rule.when);
    if (!m) return false;
    const tools = (m[1] as string).split("|");
    if (!tools.includes("*") && !tools.includes(call.tool)) return false;
    const subject = call.command ?? call.filePath ?? "";
    return glob((m[2] as string).trim(), true).test(subject.trim());
  }
  if (rule.paths) return call.filePath !== undefined && glob(rule.paths, false).test(call.filePath);
  return false;
}

export function scopedBlock(rules: Rule[], call: ToolCall): { text: string; ids: string[] } {
  const hit = rules.filter((r) => matchesScope(r, call)).sort(byPriority);
  if (hit.length === 0) return { text: "", ids: [] };
  return {
    text: `<user-rules count="${hit.length}">\n${hit.map((r) => line(r, false)).join("\n")}\n</user-rules>`,
    ids: hit.map((r) => r.id),
  };
}
