import { describe, expect, it } from "vitest";
import { loadPending, savePending } from "../src/pending.ts";
import { redact } from "../src/redact.ts";
import { parseRules, serializeRules } from "../src/rules.ts";
import { jaccard } from "../src/similar.ts";
import { approved, cli, project, read } from "./helpers.ts";

describe("propose, approve, reject", () => {
  it("propose creates a pending rule, not an active one", async () => {
    const root = project();
    const r = await cli(root, "", "propose", "Use pnpm, never npm, in this repo", "--when", "Bash(npm *)");
    expect(r.code).toBe(0);
    expect(r.out[0]).toBe("pending p1: Use pnpm, never npm, in this repo");
    expect(r.out[1]).toContain("NOT active");
    expect((await cli(root, "", "list")).out).toEqual(["no approved rules"]);
    expect((await cli(root, "", "pending")).out[0]).toContain("p1  Use pnpm");
  });

  it("the user's approve activates the rule in the readable rules file", async () => {
    const root = project();
    await cli(root, "", "propose", "Use pnpm, never npm, in this repo", "--when", "Bash(npm *)");
    expect((await cli(root, "", "approve", "p1")).out[0]).toBe(
      "approved R1: Use pnpm, never npm, in this repo",
    );
    expect(read(root, ".agent/corrections.md")).toMatch(
      /- \[R1\] Use pnpm, never npm, in this repo \{when: Bash\(npm \*\); hits: 0; violations: 0; added: \d{4}-\d\d-\d\d\}/,
    );
    expect((await cli(root, "", "pending")).out).toEqual(["no pending rules"]);
    expect((await cli(root, "", "approve", "p1")).code).toBe(1);
  });

  it("reject, edit and remove work and unknown ids exit 1", async () => {
    const root = project();
    await cli(root, "", "propose", "Always run the linter");
    expect((await cli(root, "", "reject", "1")).out).toEqual(["rejected p1"]);
    expect((await cli(root, "", "reject", "p9")).code).toBe(1);
    await approved(root, "Always run the linter before finishing");
    expect((await cli(root, "", "edit", "R1", "Run the linter and formatter before finishing")).code).toBe(0);
    expect(read(root, ".agent/corrections.md")).toContain("Run the linter and formatter before finishing");
    expect((await cli(root, "", "edit", "R7", "x")).code).toBe(1);
    expect((await cli(root, "", "remove", "R1")).code).toBe(0);
    expect((await cli(root, "", "remove", "R1")).code).toBe(1);
  });

  it("ids are never reused after a rule is removed", async () => {
    const root = project();
    await approved(root, "First rule about tabs");
    await cli(root, "", "remove", "R1");
    await approved(root, "Second rule about imports");
    expect((await cli(root, "", "list")).out[0]).toMatch(/^R2 /);
  });

  it("duplicate proposals are rejected against pending and approved rules", async () => {
    const root = project();
    await cli(root, "", "propose", "Use pnpm instead of npm in this repo");
    const dup = await cli(root, "", "propose", "use pnpm instead of npm");
    expect(dup.code).toBe(1);
    expect(dup.err[0]).toContain("already pending as p1");
    await cli(root, "", "approve", "p1");
    const again = await cli(root, "", "propose", "Use pnpm instead of npm in this repo");
    expect(again.code).toBe(1);
    expect(again.err[0]).toContain("already approved as R1");
  });

  it("usage errors exit 2 and rule text is validated", async () => {
    const root = project();
    expect((await cli(root, "", "propose")).code).toBe(2);
    expect((await cli(root, "", "propose", "x".repeat(301))).code).toBe(2);
    expect((await cli(root, "", "propose", "ok rule", "--when", "Bash(a; b)")).code).toBe(2);
    expect((await cli(root, "", "bogus")).code).toBe(2);
    expect((await cli(root, "", "--nonsense")).code).toBe(2);
    expect((await cli(root, "")).code).toBe(2);
    expect((await cli(root, "", "--help")).code).toBe(0);
  });
});

describe("redaction before save", () => {
  it("removes keys, tokens and URL credentials from rule text and the prompt excerpt", async () => {
    const root = project();
    const secret = "sk\x2dant-api03-abcdefghijklmnopqrstuvwx";
    await cli(
      root,
      "",
      "propose",
      `Call the API with ${secret} and https://bob:hunter22@example.com/x`,
      "--from",
      "my token=ghp\x5fabcdefghijklmnopqrstuvwxyz0123",
    );
    const pending = read(root, ".agent/corrections.pending.json");
    expect(pending).not.toContain(secret);
    expect(pending).not.toContain("hunter22");
    expect(pending).not.toContain("ghp\x5fabcdefghijklmnopqrstuvwxyz0123");
    expect(pending).toContain("[REDACTED]");
  });

  it("redact covers common secret shapes", () => {
    for (const s of [
      "AK\x49AABCDEFGHIJKLMNOP",
      "xoxb-1234567890-abcdef",
      "eyJhbGciOiJI.eyJzdWIiOiIx.abcDEF123456",
      "Authorization: Bearer abcdefghijklmnopqrstuv",
      "password=hunter2hunter",
      "-----BEGIN\x20PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----",
    ]) {
      expect(redact(`x ${s} y`)).toContain("[REDACTED]");
    }
    expect(redact("use pnpm not npm")).toBe("use pnpm not npm");
  });
});

describe("files", () => {
  it("rules round-trip, keeping human text and the id counter", () => {
    const source =
      "# Mine\n\nNotes I wrote.\n\n- [R2] Keep {braces} ok {hits: 4; violations: 1; added: 2026-12-13}\n- [R5] Scoped {when: Bash(npm *); paths: src/**; hits: 0; violations: 0; added: 2026-12-13}\n<!-- next-id: 9 -->\n";
    const doc = parseRules(source);
    expect(doc.nextId).toBe(9);
    expect(doc.lines.filter((l) => typeof l !== "string")).toMatchObject([
      { id: "R2", text: "Keep {braces} ok", hits: 4, violations: 1 },
      { id: "R5", when: "Bash(npm *)", paths: "src/**" },
    ]);
    expect(serializeRules(doc)).toBe(source);
  });

  it("pending rules expire after 14 days", () => {
    const root = project();
    const old = new Date(Date.now() - 15 * 86_400_000).toISOString();
    savePending(
      root,
      [
        { id: "p1", rule: "old", when: null, paths: null, fromPrompt: "", proposedAt: old },
        {
          id: "p2",
          rule: "new",
          when: null,
          paths: null,
          fromPrompt: "",
          proposedAt: new Date().toISOString(),
        },
      ],
      3,
    );
    expect(loadPending(root).items.map((p) => p.id)).toEqual(["p2"]);
    expect(loadPending(root).next).toBe(3);
  });

  it("jaccard measures rule overlap", () => {
    expect(jaccard("Use pnpm not npm", "use pnpm, never npm")).toBeGreaterThanOrEqual(0.5);
    expect(jaccard("Use pnpm not npm", "write commit messages in imperative mood")).toBeLessThan(0.2);
  });
});
