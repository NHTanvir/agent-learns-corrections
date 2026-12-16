# Why does Claude Code forget my instructions after compaction?

When a conversation is compacted, instructions you gave in chat are summarised and can be lost. Rules in `.agent/corrections.md` are not part of the chat: a `SessionStart` hook with source `compact` injects them again, so they come back after every compaction, resume and new session. Approved rules are capped at 3 KB, highest priority first.
