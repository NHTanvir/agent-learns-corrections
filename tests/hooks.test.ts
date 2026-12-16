import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { guard } from "../src/guard.ts";
import { matchesScope, sessionBlock } from "../src/inject.ts";
import { approved, bin, cli, project, read, write } from "./helpers.ts";

const hook = (root: string, agent: string, event: string, payload: object) => {
  const r = bin(root, JSON.stringify({ cwd: root, ...payload }), "hook", agent, event);
  return { status: r.status, json: r.stdout.trim() ? JSON.parse(r.stdout) : null, stderr: r.stderr };
};

describe("guard: the agent cannot approve its own rules", () => {
  const denied = (command: string) => guard("Bash", { command }).deny;
  it("denies approve, reject, edit, remove however they are spelled", () => {
    for (const c of [
      "corrections approve p1",
      "corrections   approve   3",
      "FOO=1 corrections approve p1",
      "cd x && corrections approve p1",
      "echo hi; corrections reject p2",
      "npx agent-learns-corrections approve p1",
      "/usr/local/bin/corrections approve p1",
      "node node_modules/.bin/corrections.js approve 1",
      'bash -c "corrections approve p1"',
      "true | corrections edit R1 x",
      "corrections remove R1",
      "$(corrections approve p1)",
    ]) {
      expect({ c, d: denied(c) }).toEqual({ c, d: true });
    }
  });
  it("allows read-only use", () => {
    for (const c of [
      "corrections pending",
      "corrections list",
      "corrections propose 'Use pnpm'",
      "cat .agent/corrections.md",
      "grep pnpm .agent/corrections.md",
      "git diff .agent/corrections.md",
      "ls .agent",
      "npm test",
      "echo approve corrections",
    ]) {
      expect({ c, d: denied(c) }).toEqual({ c, d: false });
    }
  });
  it("denies commands that write the rules files", () => {
    for (const c of [
      "echo '- [R9] x' >> .agent/corrections.md",
      "sed -i s/a/b/ .agent/corrections.md",
      "rm .agent/corrections.pending.json",
      "cp /tmp/x .agent/corrections.md",
      "tee .agent/corrections.md < x",
    ]) {
      expect({ c, d: denied(c) }).toEqual({ c, d: true });
    }
  });
  it("denies editing the files with edit tools but allows reading them", () => {
    expect(guard("Edit", { file_path: "/p/.agent/corrections.md" }).deny).toBe(true);
    expect(guard("Write", { file_path: "/p/.agent/corrections.pending.json" }).deny).toBe(true);
    expect(guard("Read", { file_path: "/p/.agent/corrections.md" }).deny).toBe(false);
    expect(guard("Edit", { file_path: "/p/src/a.ts" }).deny).toBe(false);
  });
});

describe("session start injection", () => {
  it("injects approved rules on startup, resume and compact (Claude) and not on clear", async () => {
    const root = project();
    await approved(root, "Use pnpm, never npm, in this repo");
    for (const source of ["startup", "resume", "compact"]) {
      const out = hook(root, "claude", "session-start", { hook_event_name: "SessionStart", source });
      expect(out.json.hookSpecificOutput.hookEventName).toBe("SessionStart");
      expect(out.json.hookSpecificOutput.additionalContext).toContain('<user-rules count="1">');
      expect(out.json.hookSpecificOutput.additionalContext).toContain("R1 Use pnpm, never npm, in this repo");
    }
    expect(hook(root, "claude", "session-start", { source: "clear" }).json).toBeNull();
    expect(read(root, ".agent/corrections.md")).toContain("hits: 3");
  });

  it("is silent when there are no rules", () => {
    const root = project();
    const out = bin(
      root,
      JSON.stringify({ cwd: root, source: "startup" }),
      "hook",
      "claude",
      "session-start",
    );
    expect(out.status).toBe(0);
    expect(out.stdout).toBe("");
  });

  it("respects the 3 KB cap and injects highest priority first", async () => {
    const root = project();
    for (let i = 0; i < 60; i++)
      await approved(root, `Prefer lib${i}a over lib${i}b for module${i}c handling tasks in zone${i}d code`);
    write(
      root,
      ".agent/corrections.md",
      read(root, ".agent/corrections.md")
        .replace(/(\[R42\].*)violations: 0/, "$1violations: 5")
        .replace(/(\[R7\].*)hits: 0/, "$1hits: 4"),
    );
    const block = sessionBlock(
      (await import("../src/rules.ts")).rulesOf((await import("../src/rules.ts")).loadRules(root)),
    );
    expect(Buffer.byteLength(block.text)).toBeLessThanOrEqual(3072);
    expect(block.ids.length).toBeLessThan(60);
    expect(block.ids.slice(0, 2)).toEqual(["R42", "R7"]);
    expect(block.text).toContain(`count="${block.ids.length}"`);
  });

  it("Gemini gets scoped rules at session start, labelled, and no compact source", async () => {
    const root = project();
    await approved(root, "Never run npm", "--when", "Bash(npm *)");
    const out = hook(root, "gemini", "session-start", { source: "startup" });
    expect(out.json.hookSpecificOutput.additionalContext).toContain("R1 Never run npm [when Bash(npm *)]");
    expect(hook(root, "gemini", "session-start", { source: "compact" }).json).toBeNull();
  });
});

describe("scoped injection before a tool runs", () => {
  it("injects a Bash-scoped rule only for matching commands", async () => {
    const root = project();
    await approved(root, "Use pnpm, never npm", "--when", "Bash(npm *)");
    const hit = hook(root, "claude", "pre-tool", {
      hook_event_name: "PreToolUse",
      tool_name: "Bash",
      tool_input: { command: "npm install left-pad" },
    });
    expect(hit.json.hookSpecificOutput).toMatchObject({ hookEventName: "PreToolUse" });
    expect(hit.json.hookSpecificOutput.additionalContext).toContain("R1 Use pnpm, never npm");
    expect(
      hook(root, "claude", "pre-tool", { tool_name: "Bash", tool_input: { command: "pnpm install" } }).json,
    ).toBeNull();
    expect(
      hook(root, "claude", "pre-tool", { tool_name: "Edit", tool_input: { file_path: "a.ts" } }).json,
    ).toBeNull();
  });

  it("a paths-scoped rule matches the relative file path", async () => {
    const root = project();
    await approved(root, "Validate input in every handler", "--paths", "src/api/**");
    const hit = hook(root, "claude", "pre-tool", {
      tool_name: "Edit",
      tool_input: { file_path: `${root}/src/api/users/get.ts` },
    });
    expect(hit.json.hookSpecificOutput.additionalContext).toContain("Validate input");
    expect(
      hook(root, "claude", "pre-tool", {
        tool_name: "Edit",
        tool_input: { file_path: `${root}/src/ui/a.ts` },
      }).json,
    ).toBeNull();
  });

  it("scope matching handles tools, wildcards and bad specs", () => {
    const rule = { id: "R1", text: "x", hits: 0, violations: 0, added: "" };
    expect(matchesScope({ ...rule, when: "Bash|Edit(*)" }, { tool: "Edit", filePath: "a" })).toBe(true);
    expect(
      matchesScope({ ...rule, when: "Bash(git push*)" }, { tool: "Bash", command: "git push origin main" }),
    ).toBe(true);
    expect(matchesScope({ ...rule, when: "garbage" }, { tool: "Bash", command: "x" })).toBe(false);
    expect(matchesScope(rule, { tool: "Bash", command: "x" })).toBe(false);
  });

  it("the guard denies through the hook in each agent's own format", () => {
    const root = project();
    const claude = hook(root, "claude", "pre-tool", {
      tool_name: "Bash",
      tool_input: { command: "corrections approve p1" },
    });
    expect(claude.json.hookSpecificOutput).toMatchObject({
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
    });
    const codex = hook(root, "codex", "pre-tool", {
      tool_name: "Bash",
      tool_input: { command: "corrections approve p1" },
    });
    expect(codex.json.hookSpecificOutput.permissionDecision).toBe("deny");
    const gemini = hook(root, "gemini", "pre-tool", {
      tool_name: "run_shell_command",
      tool_input: { command: "corrections approve p1" },
    });
    expect(gemini.json).toMatchObject({ decision: "deny" });
    expect(gemini.json.reason).toContain("user only");
    expect(
      hook(root, "gemini", "pre-tool", {
        tool_name: "write_file",
        tool_input: { file_path: ".agent/corrections.md", content: "x" },
      }).json.decision,
    ).toBe("deny");
  });
});

describe("correction prompts", () => {
  it("asks the agent to propose a rule when the user corrects it (each agent's event name)", () => {
    const root = project();
    const claude = hook(root, "claude", "prompt", {
      hook_event_name: "UserPromptSubmit",
      prompt: "No, use pnpm not npm.",
    });
    expect(claude.json.hookSpecificOutput.hookEventName).toBe("UserPromptSubmit");
    expect(claude.json.hookSpecificOutput.additionalContext).toContain("corrections propose");
    expect(claude.json.hookSpecificOutput.additionalContext).toContain("you cannot approve it");
    expect(
      hook(root, "gemini", "prompt", { prompt: "No, use pnpm not npm." }).json.hookSpecificOutput
        .hookEventName,
    ).toBe("BeforeAgent");
    expect(
      hook(root, "codex", "prompt", { prompt: "No, use pnpm not npm." }).json.hookSpecificOutput
        .hookEventName,
    ).toBe("UserPromptSubmit");
  });

  it("stays silent for ordinary prompts and pasted logs", () => {
    const root = project();
    expect(hook(root, "claude", "prompt", { prompt: "Add a retry to the upload function." }).json).toBeNull();
    expect(
      hook(root, "claude", "prompt", { prompt: "```\nstop using var\n```\nconvert this" }).json,
    ).toBeNull();
  });

  it("a repeated correction counts a violation and tells the agent the rule was broken again", async () => {
    const root = project();
    await approved(root, "Use pnpm, never npm, in this repo");
    const out = hook(root, "claude", "prompt", {
      prompt: "I told you to use pnpm, not npm. Stop using npm.",
    });
    expect(out.json.hookSpecificOutput.additionalContext).toContain("Rule R1 was broken again (1×)");
    expect(out.json.hookSpecificOutput.additionalContext).not.toContain("corrections propose");
    hook(root, "claude", "prompt", { prompt: "No, use pnpm not npm, I told you." });
    expect(read(root, ".agent/corrections.md")).toContain("violations: 2");
    expect((await cli(root, "", "list")).out[0]).toContain("broken 2×");
  });

  it("a hook never breaks the agent: bad stdin exits 0", () => {
    const root = project();
    const r = bin(root, "{not json", "hook", "claude", "prompt");
    expect(r.status).toBe(0);
    expect(r.stderr).toContain("corrections hook:");
  });
});

describe("package", () => {
  it("the built binary is a single file with a shebang", () => {
    expect(readFileSync("dist/cli.js", "utf8").startsWith("#!/usr/bin/env node")).toBe(true);
  });
});
