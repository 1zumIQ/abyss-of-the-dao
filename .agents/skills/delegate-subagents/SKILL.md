---
name: delegate-subagents
description: Explicit-only DaoYuan workflow for splitting a user-requested task into independent, bounded subagent assignments and synthesizing verified results. Use only when the user explicitly invokes `$delegate-subagents` or asks for `delegate-subagents` by name. Never invoke implicitly, even when parallel work could help; ordinary analysis, review, diagnosis, implementation, and testing requests proceed without this workflow.
---

# Delegate Subagents

Enter this workflow only after the user explicitly invokes `$delegate-subagents` or names `delegate-subagents`. Without that explicit request, do the work directly and do not spawn subagents because this workflow happens to fit.

## 1. Orient

- Read every applicable `AGENTS.md` and inspect the current repository status before assigning work.
- Establish the user's requested outcome, authorization boundary, active worktree, relevant delivery unit, and known evidence.
- Confirm that the task contains concrete units that can proceed independently. Do not create artificial parallelism for a trivial, tightly coupled, or decision-heavy task; state why delegation is unsafe or wasteful and keep that work in the primary thread.

## 2. Design assignments

- Make every assignment bounded, independent, and independently reportable.
- Prefer `code_mapper` for repository ownership and execution-path discovery, `docs_researcher` for version-specific primary-source research, `verifier` for safe local validation, and `reviewer` for independent correctness and risk review.
- Use the built-in `worker` only for one clearly scoped implementation unit after ownership, expected behavior, and relevant constraints are established.
- Keep requirements, architecture decisions, integration, conflict resolution, and user communication in the primary thread.
- Give each subagent a self-contained prompt containing the exact question, worktree path, scope and non-goals, applicable constraints, expected evidence, and required output shape. Pass only the context needed for that assignment.

## 3. Dispatch and coordinate

- Parallelize read-heavy exploration, documentation research, and other independent work when it materially improves speed or evidence quality.
- Run dependent work sequentially. Do not start implementation before prerequisite exploration or decisions finish.
- Never assign overlapping source edits to multiple agents. Use at most one source-writing agent for a shared contract or execution path, and keep commits with the primary agent.
- Do not delegate approval decisions or widen the parent turn's authority. Subagents must not commit, push, deploy, publish, mutate remote data, install dependencies, call paid services, or perform destructive actions unless the user explicitly authorized that exact action.
- Wait for every requested result before making a dependent change or synthesizing the outcome. Steer or stop agents that drift beyond their assignment.

## 4. Verify and synthesize

- Treat every subagent report as a claim. Inspect relevant files, diffs, commands, artifacts, and source references before adopting it.
- Resolve contradictions against repository and runtime evidence. Distinguish confirmed facts, inference, open questions, and unverified boundaries.
- Use fresh verification from the correct worktree for completion claims; do not substitute an implementer summary or prior output.
- Complete resource-heavy verification before starting final review. Give the reviewer the scoped diff, acceptance criteria, and compact verification results rather than raw logs or an implementer-authored conclusion.
- Return one consolidated result with assignments performed, verified outcome, material findings or changes, exact validation evidence, and remaining risks or evidence gaps.
