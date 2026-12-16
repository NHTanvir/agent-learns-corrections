# agent-learns-corrections: stop Claude Code, Codex and Gemini CLI forgetting your corrections

Correct your agent once, approve the rule it drafts, and never repeat yourself, even after compaction or in a different agent.

```
npm i -g agent-learns-corrections
corrections init --agent claude      # hooks + .agent/corrections.md (diff first, --yes to write)
corrections pending                  # review drafted rules; corrections approve 3
```

## How it works

1. You say "No, use pnpm not npm." A `UserPromptSubmit` hook (Gemini: `BeforeAgent`) recognises correction language and tells the agent to draft a one-line rule with `corrections propose`.
2. The rule is **pending**. Only you activate it, in your own terminal: `corrections approve p1`. A `PreToolUse` hook denies the agent running `approve`, `reject`, `edit`, `remove` or writing the rules files.
3. Approved rules live in `.agent/corrections.md`, a plain git-diffable file:
   `- [R3] Use pnpm, never npm, in this repo {when: Bash(npm *); hits: 4; violations: 1; added: 2026-12-13}`
4. `SessionStart` injects them on `startup`, `resume` and `compact` (Claude, Codex; Gemini: `startup`, `resume`, `clear`), capped at 3 KB, most-hit and most-broken first. Scoped rules (`--when "Bash(npm *)"`, `--paths "src/api/**"`) are injected right before the matching tool runs (Claude, Codex). Gemini has no tool-context injection, so it gets scoped rules at session start, labelled.
5. If you correct the same thing again, the matching rule counts a *violation*, moves up in priority and the agent is told "Rule R3 was broken again".

Rule text is redacted (keys, tokens, URL credentials) before it is saved. Assistant text is never saved on its own.

## Commands

| Command | |
|---|---|
| `corrections propose "<rule>" [--when W] [--paths G] [--from TEXT]` | draft a rule (pending) |
| `corrections pending` / `approve <id>` / `reject <id>` | review (user only) |
| `corrections list` / `edit <Rn> "<text>"` / `remove <Rn>` | manage approved rules |
| `corrections export --to AGENTS.md\|CLAUDE.md\|GEMINI.md [--yes]` | managed block, diff first |
| `corrections init --agent claude\|codex\|gemini [--yes]` | install hooks, backs up existing settings |

Exit codes: 0 ok, 1 not found or duplicate, 2 usage. Extra detection patterns: `.agent/corrections.patterns.json` (`[{"pattern": "...", "weight": 3}]`).

## Limits

- The guard is a guardrail, not a sandbox: an agent determined to bypass a hook can. Add your agent's own permission deny rules for `corrections approve` if you need more.
- English correction patterns only. On the author's 186 labelled prompts the detector scores 100% precision and 73% recall; the prompts were written by the same author, so expect lower precision on real traffic.
- Codex asks you to trust newly added hooks.

## FAQ

- [Why does Claude Code forget my instructions after compaction?](docs/faq/compaction.md)
- [Rules file vs CLAUDE.md](docs/faq/rules-vs-claude-md.md)
- [agent-learns-corrections vs pro-workflow](docs/vs-pro-workflow.md)

MIT licensed.
