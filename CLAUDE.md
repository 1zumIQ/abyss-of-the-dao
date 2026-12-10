# Claude Code instructions

@AGENTS.md

The committed SessionStart hook runs `pnpm bootstrap:cloud` in Anthropic-hosted
cloud sessions and `pnpm bootstrap` in linked local worktrees. It skips
the primary local checkout. Do not duplicate that install concurrently; inspect
the hook log named in its status output if setup fails.

Repository hooks are unavailable in Claude project cloud threads and sessions
with multiple repositories. In those surfaces, use the environment setup script
from `docs/operations/cloud-development.md`, then run `pnpm bootstrap:cloud`
explicitly. Project Skills are the relative links under `.claude/skills/`.
