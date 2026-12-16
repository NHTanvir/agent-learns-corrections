import { describe, expect, it } from "vitest";
import { mergeSettings } from "../src/init.ts";
import { approved, cli, project, read, write } from "./helpers.ts";

describe("init", () => {
  it("shows a diff and writes nothing without --yes", async () => {
    const root = project();
    const r = await cli(root, "", "init", "--agent", "claude");
    expect(r.out.join("\n")).toContain('"command": "corrections hook claude prompt"');
    expect(r.out.at(-1)).toContain("Nothing written");
    expect(() => read(root, ".claude/settings.json")).toThrow();
  });

  it("--yes writes Claude hooks, the rules file and the /corrections command", async () => {
    const root = project();
    await cli(root, "", "init", "--agent", "claude", "--yes");
    const settings = JSON.parse(read(root, ".claude/settings.json"));
    expect(Object.keys(settings.hooks)).toEqual(["SessionStart", "UserPromptSubmit", "PreToolUse"]);
    expect(settings.hooks.SessionStart[0].matcher).toBe("startup|resume|compact");
    expect(settings.hooks.PreToolUse[0].hooks[0]).toMatchObject({
      type: "command",
      command: "corrections hook claude pre-tool",
    });
    expect(read(root, ".agent/corrections.md")).toContain("# Corrections");
    expect(read(root, ".claude/commands/corrections.md")).toContain("!`corrections pending`");
  });

  it("merges into existing settings, keeps other hooks, backs up, and is idempotent", async () => {
    const root = project();
    write(
      root,
      ".claude/settings.json",
      JSON.stringify(
        {
          model: "x",
          hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "my-linter" }] }] },
        },
        null,
        2,
      ),
    );
    await cli(root, "", "init", "--agent", "claude", "--yes");
    const settings = JSON.parse(read(root, ".claude/settings.json"));
    expect(settings.model).toBe("x");
    expect(settings.hooks.PreToolUse).toHaveLength(2);
    expect(JSON.parse(read(root, ".claude/settings.json.bak")).hooks.PreToolUse).toHaveLength(1);
    const again = await cli(root, "", "init", "--agent", "claude", "--yes");
    expect(again.out[0]).toContain("already installed");
    expect(JSON.parse(read(root, ".claude/settings.json")).hooks.PreToolUse).toHaveLength(2);
  });

  it("uses each agent's own events, files and a custom launcher", async () => {
    const root = project();
    await cli(root, "", "init", "--agent", "gemini", "--yes", "--command", "npx -y agent-learns-corrections");
    const gemini = JSON.parse(read(root, ".gemini/settings.json"));
    expect(Object.keys(gemini.hooks)).toEqual(["SessionStart", "BeforeAgent", "BeforeTool"]);
    expect(gemini.hooks.BeforeAgent[0].hooks[0].command).toBe(
      "npx -y agent-learns-corrections hook gemini prompt",
    );
    expect(gemini.hooks.SessionStart[0].matcher).toBe("startup|resume|clear");
    await cli(root, "", "init", "--agent", "codex", "--yes");
    expect(JSON.parse(read(root, ".codex/hooks.json")).hooks.SessionStart[0].hooks[0].command).toBe(
      "corrections hook codex session-start",
    );
  });

  it("refuses a settings file with comments and bad usage", async () => {
    expect(() => mergeSettings("{ // c\n}", "claude", "corrections")).toThrow(/not plain JSON/);
    const root = project();
    write(root, ".claude/settings.json", "{ // c\n}");
    expect((await cli(root, "", "init", "--agent", "claude", "--yes")).code).toBe(2);
    expect((await cli(root, "", "init", "--agent", "vim")).code).toBe(2);
  });
});

describe("export", () => {
  it("writes a managed block idempotently and keeps human text", async () => {
    const root = project();
    await approved(root, "Use pnpm, never npm");
    await approved(root, "Validate input", "--paths", "src/api/**");
    write(root, "AGENTS.md", "# My agents file\n\nHuman notes.\n");
    const preview = await cli(root, "", "export", "--to", "AGENTS.md");
    expect(preview.out.join("\n")).toContain("+- Use pnpm, never npm");
    expect(read(root, "AGENTS.md")).not.toContain("agent-learns-corrections");
    await cli(root, "", "export", "--to", "AGENTS.md", "--yes");
    const first = read(root, "AGENTS.md");
    expect(first.startsWith("# My agents file\n\nHuman notes.\n")).toBe(true);
    expect(first).toContain("- Validate input (paths src/api/**)");
    expect((await cli(root, "", "export", "--to", "AGENTS.md", "--yes")).out[0]).toContain(
      "already up to date",
    );
    await approved(root, "Always write the test first");
    await cli(root, "", "export", "--to", "AGENTS.md", "--yes");
    const next = read(root, "AGENTS.md");
    expect(next.match(/agent-learns-corrections:start/g)).toHaveLength(1);
    expect(next).toContain("Always write the test first");
    expect(next.startsWith("# My agents file\n\nHuman notes.\n")).toBe(true);
  });

  it("only exports to agent instruction files", async () => {
    const root = project();
    expect((await cli(root, "", "export", "--to", "notes.txt")).code).toBe(2);
    expect((await cli(root, "", "export")).code).toBe(2);
  });
});
