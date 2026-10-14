# Quackback feedback templates

These English source templates support feature, bug and experience feedback.
Use only sections that help the actual post. English is the default output locale;
translate the structure and prose into Chinese only when the user requests it.
Remote board/status/tag labels remain the existing business metadata listed in
SKILL.md, independently of the post language.

## Feature request

```markdown
# [<Scope>] Add <capability> to <module>

## Context

<The current task and pain point; why the existing behavior is insufficient.>

## Proposal

<The requested capability and result of the user's action.>

## Interaction

- <Primary state/action.>
- <Relevant search, filter or selection behavior.>
- <Desktop/mobile/platform boundaries.>

## Expected benefit

- <Concrete improvement to effort, space, understanding or outcomes.>
```

Example title: `[WIKI] Add an independent collapse control to desktop Gallery filters`.
Explain the collapse action and retained filters without inventing a whole-Gallery
collapse mode or promising unsupported no-impact behavior.

## Bug report

```markdown
# [<Scope>] <Module> shows <observed failure>

## Problem

<Actual environment, triggering action and observed failure.>

## Reproduction

1. <Open the relevant page or feature.>
2. <Perform the action.>
3. <Repeat or vary the relevant condition.>

## Actual result

- <Visible error or incorrect behavior.>
- <Relevant delay, leftover state or inconsistency.>

## Performance evidence

<Only include accessible measurements; identify baseline, trace or proposed target.>

## Expected result

<Observable corrected behavior and any justified quantitative acceptance target.>
```

Example title: `[Workshop] Portrait transitions stall in mobile TauriTavern WebView modals`.
Describe target-image delay, retained old image, crossfade/height behavior and
actual host differences. Use current accessible traces for timings; do not invent
attachments or repeat fixed display bugs as current failures.

## Experience feedback

```markdown
# [<Scope>] Improve <specific experience> in <context>

## Use case

<The user's task and context.>

## Friction

<What is confusing, repetitive or burdensome.>

## Impact

<Effect on understanding, effort, continuity or accessibility.>

## Desired experience

<What the user should see, understand or accomplish; concrete copy/actions when useful.>
```

Experience feedback does not require proving a software defect or inventing
performance metrics. Use the dominant user concern: reproducible errors or
performance regressions belong to bugs; comprehension/interaction friction can
be experience feedback.

## Shared rules

Use an accurate bracketed Scope, one main problem, and separate facts, inference
and desired outcomes. Keep only evidence relevant to the current decision.
Do not fabricate attachments or copy implementation plans, commit history or
full test logs. Readers should understand why the issue matters, whom it affects
and how to reproduce or accept the result directly from the post.
