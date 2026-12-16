# agent-learns-corrections vs pro-workflow

| | agent-learns-corrections | [pro-workflow](https://github.com/rohitg00/pro-workflow) |
|---|---|---|
| Scope | one job: approved correction rules | broad kit: wiki, 17 skills, worktree and team workflows, LLM council |
| Approval | every rule needs `approve`; the agent is blocked from approving | rules can be saved from `[LEARN]` blocks in replies |
| Storage | `.agent/corrections.md`, plain text | SQLite (native module) |
| Setup | `corrections init` | `npm ci && npm run build && npm run db:init` |
| Agents | Claude Code, Codex CLI, Gemini CLI | full features Claude-only |
| Licence | MIT, LICENSE file | none in the repo |

Pick pro-workflow if you want its wiki and workflows inside Claude Code; pick this if you only want corrections that stick.
