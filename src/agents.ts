export const AGENTS = ["claude", "codex", "gemini"] as const;
export type Agent = (typeof AGENTS)[number];
export type HookEvent = "session-start" | "prompt" | "pre-tool";
export const EVENTS: HookEvent[] = ["session-start", "prompt", "pre-tool"];

export interface HookInput {
  cwd?: string;
  source?: string;
  prompt?: string;
  tool: string;
  input: Record<string, unknown>;
}

const GEMINI_TOOLS: Record<string, string> = {
  run_shell_command: "Bash",
  write_file: "Write",
  replace: "Edit",
  read_file: "Read",
};

export function parseInput(agent: Agent, raw: string): HookInput {
  const data = (raw.trim() === "" ? {} : JSON.parse(raw)) as Record<string, unknown>;
  const toolName = typeof data.tool_name === "string" ? data.tool_name : "";
  const input =
    typeof data.tool_input === "object" && data.tool_input !== null
      ? (data.tool_input as Record<string, unknown>)
      : {};
  return {
    cwd: typeof data.cwd === "string" ? data.cwd : undefined,
    source: typeof data.source === "string" ? data.source : undefined,
    prompt: typeof data.prompt === "string" ? data.prompt : undefined,
    tool: agent === "gemini" ? (GEMINI_TOOLS[toolName] ?? toolName) : toolName,
    input,
  };
}

/** Sources at which rules are re-injected. Gemini has no compaction source. */
export function injectsAt(agent: Agent, source: string | undefined): boolean {
  const wanted = agent === "gemini" ? ["startup", "resume", "clear"] : ["startup", "resume", "compact"];
  return source === undefined || wanted.includes(source);
}

const EVENT_NAME: Record<Agent, Record<HookEvent, string>> = {
  claude: { "session-start": "SessionStart", prompt: "UserPromptSubmit", "pre-tool": "PreToolUse" },
  codex: { "session-start": "SessionStart", prompt: "UserPromptSubmit", "pre-tool": "PreToolUse" },
  gemini: { "session-start": "SessionStart", prompt: "BeforeAgent", "pre-tool": "BeforeTool" },
};

/** JSON a hook prints on stdout; null means print nothing. */
export function output(
  agent: Agent,
  event: HookEvent,
  result: { context?: string; deny?: string },
): string | null {
  const name = EVENT_NAME[agent][event];
  if (result.deny) {
    if (agent === "gemini") return JSON.stringify({ decision: "deny", reason: result.deny });
    return JSON.stringify({
      hookSpecificOutput: {
        hookEventName: name,
        permissionDecision: "deny",
        permissionDecisionReason: result.deny,
      },
    });
  }
  if (!result.context) return null;
  if (agent === "gemini" && event === "pre-tool") return null;
  return JSON.stringify({ hookSpecificOutput: { hookEventName: name, additionalContext: result.context } });
}

export function toolFile(input: Record<string, unknown>): string | undefined {
  for (const key of ["file_path", "path", "filePath", "absolute_path"]) {
    const v = input[key];
    if (typeof v === "string") return v;
  }
  return undefined;
}

interface Group {
  matcher?: string;
  hooks: { type: "command"; command: string; name?: string; timeout?: number }[];
}

/** The hooks this tool installs for one agent. `prefix` is how to launch the CLI, e.g. `corrections`. */
export function hookConfig(agent: Agent, prefix: string): Record<string, Group[]> {
  const cmd = (event: HookEvent): Group["hooks"] => [
    {
      type: "command",
      command: `${prefix} hook ${agent} ${event}`,
      ...(agent === "gemini" ? { name: `corrections-${event}` } : {}),
      timeout: agent === "gemini" ? 5000 : 10,
    },
  ];
  if (agent === "gemini") {
    return {
      SessionStart: [{ matcher: "startup|resume|clear", hooks: cmd("session-start") }],
      BeforeAgent: [{ matcher: "*", hooks: cmd("prompt") }],
      BeforeTool: [{ matcher: "run_shell_command|write_file|replace", hooks: cmd("pre-tool") }],
    };
  }
  return {
    SessionStart: [
      {
        matcher: agent === "claude" ? "startup|resume|compact" : "startup|resume",
        hooks: cmd("session-start"),
      },
    ],
    UserPromptSubmit: [{ hooks: cmd("prompt") }],
    PreToolUse: [
      {
        matcher: agent === "claude" ? "Bash|Edit|Write|MultiEdit|NotebookEdit" : "*",
        hooks: cmd("pre-tool"),
      },
    ],
  };
}

export function settingsFile(agent: Agent): string {
  return agent === "claude"
    ? ".claude/settings.json"
    : agent === "gemini"
      ? ".gemini/settings.json"
      : ".codex/hooks.json";
}
