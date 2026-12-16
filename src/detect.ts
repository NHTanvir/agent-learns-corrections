import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface Signal {
  id: string;
  pattern: RegExp;
  weight: number;
}

export const THRESHOLD = 3;

const GERUND_STOP = String.raw`\b(?:stop|quit)\s+(?!the\b)[a-z]+ing\b`;
const DONT_VERB = String.raw`\b(?:don'?t|do not|never|stop)\s+(?:ever\s+)?(?:use|add|write|change|touch|modify|edit|delete|remove|create|commit|push|run|install|import|call|put|make|leave|log|print|format|reformat|mock|force|hardcode|guess|assume|bump|rewrite|rename|copy|skip|ignore|generate|include|expose|store|send|bypass|disable|override|amend|squash)\b`;

export const SIGNALS: Signal[] = [
  {
    id: "start-no",
    weight: 2,
    pattern:
      /^\s*(?:no|nope|nah)\b[,.!:;\s—–-]+(?![,.!:;\s—–-])(?!(?:i|we|it|there|thanks|thank|worries|problem|idea|need|rush|longer|matter|doubt|way|one)\b)/i,
  },
  {
    id: "told-you",
    weight: 3,
    pattern: /\bi(?:'ve| have)?\s+(?:already\s+|just\s+)?(?:told|asked)\s+you\b/i,
  },
  {
    id: "said-use",
    weight: 3,
    pattern: /\bi\s+(?:already\s+)?said\s+(?:to\s+)?(?:use|no|not|don'?t|never|always|stop|keep)\b/i,
  },
  { id: "stop-gerund", weight: 3, pattern: new RegExp(GERUND_STOP, "i") },
  {
    id: "you-keep",
    weight: 3,
    pattern: /\byou(?:'re|\s+are)?\s+(?:still\s+|always\s+|constantly\s+|again\s+)?(?:keep|kept|keeps)\b/i,
  },
  {
    id: "you-always-never",
    weight: 3,
    pattern:
      /\byou\s+(?:always|never|constantly)\s+(?!know|need)\w+|\byou(?:'re|\s+are)\s+still\s+(?!need)\w+ing\b/i,
  },
  {
    id: "not-what-i",
    weight: 3,
    pattern:
      /\b(?:that'?s|that is|this is|it'?s)\s+not\s+(?:what|how|right|correct|the right)\b|\bnot\s+what\s+i\s+(?:asked|wanted|meant|said|told)\b/i,
  },
  {
    id: "thats-wrong",
    weight: 3,
    pattern: /\b(?:that'?s|that is|this is)\s+(?:wrong|incorrect)\b|^\s*(?:wrong|incorrect)\s*[.,!:]/i,
  },
  {
    id: "wrong-x",
    weight: 2,
    pattern:
      /\bwrong\s+(?:way|approach|file|command|tool|version|folder|directory|branch|style|library|one|again)\b/i,
  },
  {
    id: "again-with",
    weight: 3,
    pattern:
      /^\s*again\s+with\b|^\s*not again\b|\b(?:same\s+(?:mistake|thing|error)|third time|second time|again and again)\b/i,
  },
  { id: "dont-verb", weight: 2, pattern: new RegExp(DONT_VERB, "i") },
  { id: "always-start", weight: 2, pattern: /^\s*(?:please\s+)?always\s+\w+/i },
  {
    id: "lasting",
    weight: 1,
    pattern:
      /\b(?:from now on|going forward|in this (?:repo|project|codebase)|every time|each time|next time|always|never|remember (?:to|that)|whenever)\b/i,
  },
  {
    id: "should-have",
    weight: 3,
    pattern:
      /\byou\s+should(?:n'?t|\s+not|\s+have|'ve|\s+never|\s+always)\b|\byou(?:'re| are) not supposed to\b/i,
  },
  {
    id: "use-instead",
    weight: 2,
    pattern:
      /\buse\s+[\w`'./-]+(?:\s+\w+){0,3}?\s+(?:instead|not|rather than)\b|\binstead of\b|\brather than\b/i,
  },
  {
    id: "we-use",
    weight: 2,
    pattern: /\bwe\s+(?:don'?t|do not|never|always|use|agreed|decided)\b|\bthe repo uses\b/i,
  },
  {
    id: "why-you",
    weight: 2,
    pattern:
      /\bwhy\s+(?:are|did|do|would)\s+you\b(?:\s+\w+){0,3}\s+(?:use|using|add|adding|change|changing|write|writing|create|creating|run|running|delete|deleting|remove|removing|touch|touching|ignore|ignoring|keep|keeping)\b/i,
  },
  {
    id: "repeat-complaint",
    weight: 3,
    pattern:
      /\b(?:i keep telling you|how many times|i'?ve told you|told you before|said before|like i said)\b/i,
  },
  { id: "forget", weight: 1, pattern: /\b(?:you forgot|don'?t forget)\b/i },
  { id: "forgot-again", weight: 2, pattern: /\byou forgot again\b|\byou always forget\b/i },
];

export const NEGATIVE: Signal[] = [
  {
    id: "one-off",
    weight: -3,
    pattern:
      /\b(?:for (?:now|this (?:task|pr|commit|file|step|time|session|change)|today)|in this (?:pr|commit|file|session|task|change)|just (?:this|for)|only (?:for|in) this|too much)\b/i,
  },
  {
    id: "task-opener",
    weight: -2,
    pattern:
      /^\s*(?:explain|describe|summari[sz]e|document|write|add|create|implement|generate|show|list|tell|help|compare|check|can you|could you|would you|let'?s|rename|delete|remove|run|install|update|refactor|fix|make|continue|merge|stop here)\b/i,
  },
  {
    id: "question",
    weight: -2,
    pattern:
      /^\s*(?:what|how|why|which|where|when|who|is|are|do|does|can|could|would|should|did)\b[^.!]*\?\s*$/i,
  },
  {
    id: "thanks",
    weight: -2,
    pattern: /\b(?:thanks|thank you|looks good|lgtm|great|perfect|nice work|good job|awesome)\b/i,
  },
  { id: "never-mind", weight: -3, pattern: /\bnever\s*mind\b|\bno\s+worries\b|\bno\s+problem\b/i },
  { id: "quoted-source", weight: -2, pattern: /\b(?:readme|docs?|it) says\b|\bthe text said\b/i },
];

const LOG_LINE = [
  /^\s*at\s+\S+.*(?:\(.*\)|:\d+)/,
  /^\s*(?:Traceback \(most recent call last\)|File ".*", line \d+)/,
  /^\s*\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/,
  /^\s*\[\d{2}:\d{2}/,
  /^\s*(?:\$|>>>)\s/,
  /^\s*>\s/,
  /^\s*(?:FAIL|PASS|ERROR|WARN|WARNING|INFO|DEBUG|npm ERR!|Error:|TypeError|ReferenceError|SyntaxError|ModuleNotFoundError)\b/,
  /[●✓✗✔✘]/,
  /^\s*(?:@@|diff --git)/,
];

/** The user's own words: no fenced code, no pasted logs, no quoted lines. */
export function clean(prompt: string): string {
  const noFences = prompt.replace(/```[\s\S]*?(?:```|$)/g, " ");
  return noFences
    .split("\n")
    .filter((line) => !LOG_LINE.some((re) => re.test(line)))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

export interface Detection {
  score: number;
  matched: string[];
  isCorrection: boolean;
}

export function detect(prompt: string, extra: Signal[] = []): Detection {
  const text = clean(prompt);
  let score = 0;
  const matched: string[] = [];
  for (const signal of [...SIGNALS, ...NEGATIVE, ...extra]) {
    if (signal.pattern.test(text)) {
      score += signal.weight;
      matched.push(signal.id);
    }
  }
  if (text.length > 1200) {
    score -= 2;
    matched.push("long");
  }
  return { score, matched, isCorrection: text !== "" && score >= THRESHOLD };
}

/** Extra patterns from `.agent/corrections.patterns.json`: [{"pattern": "...", "weight": 3}]. */
export function loadExtraSignals(root: string): Signal[] {
  const file = join(root, ".agent", "corrections.patterns.json");
  if (!existsSync(file)) return [];
  try {
    const data = JSON.parse(readFileSync(file, "utf8")) as {
      pattern?: string;
      weight?: number;
      id?: string;
    }[];
    return data.flatMap((entry, i) =>
      typeof entry.pattern === "string" && typeof entry.weight === "number"
        ? [{ id: entry.id ?? `custom-${i}`, pattern: new RegExp(entry.pattern, "i"), weight: entry.weight }]
        : [],
    );
  } catch {
    return [];
  }
}
