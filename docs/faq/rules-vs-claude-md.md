# Rules file vs CLAUDE.md: which should I use?

Use `CLAUDE.md` / `AGENTS.md` for project facts you write yourself. Use `.agent/corrections.md` for preferences the agent learned from your corrections: every rule was approved by you, carries hit and violation counts, can be scoped to a tool or path, and works across Claude Code, Codex and Gemini CLI. `corrections export --to AGENTS.md` copies the approved rules into a managed block if you want them in the instruction file too.
