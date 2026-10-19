---
name: quackback-feedback-posts
description: Draft or publish evidence-backed DaoYuan Quackback feature requests, bug reports and experience feedback in the requested language; use English by default and Chinese only when requested.
---

# DaoYuan Quackback feedback

Turn product requests, observed bugs or usability friction into concise, actionable
feedback that readers can reproduce or accept. Use English by default. When the
user explicitly requests Chinese, localize the post into Chinese; do not infer
its language from the remote board's stored labels.

Read [post templates](references/post-templates.md) before drafting. For performance,
WebView, TauriTavern or delivered-feature claims, consult the relevant
[evidence sources](references/evidence-sources.md) and current source/documents.

## Feedback category

Choose one main problem per post. Separate independent requests. Keep bugs distinct
from feature requests and avoid presenting unsupported theories as conclusions.
The remote project's existing metadata uses these Chinese translations:

| Category | Purpose | Existing remote board label |
| --- | --- | --- |
| Feature request | Add a capability or improve otherwise working behavior | `功能建议` |
| Bug report | Reproducible discrepancy, error, performance or compatibility regression | `问题反馈` |
| Experience feedback | Friction in usability, wording, interaction or accessibility | `体验反馈` |

These are stored business labels, not the developer-document or post-language
policy. Preserve the remote labels; do not rename boards as part of drafting.

## Evidence and wording

- Read current source/specifications to confirm product names, boundaries, delivered
  fixes and remaining problems. Distinguish observed facts, source-based inference
  and requested acceptance criteria. Mark inference clearly.
- Historical measurements require an accessible source, units and environment.
  Label them as historical baselines or proposed acceptance metrics. Never invent
  recordings, frames, timestamps, screenshots, traces or attachments.
- A fixed problem is not a current bug. Use history only for relevant remaining
  problems, evidence limits or baselines. Separate desktop, simulator, real-device
  and WebView results instead of extrapolating one environment to another.
- English copy uses DaoYuan; a requested Chinese translation uses the localized
  product name. Preserve technical names such as TauriTavern, Gallery and WebView.
- Start titles with `[Scope]`, using `[WIKI]`, `[Workshop]` or `[WIKI/Workshop]`
  where appropriate, followed by the concrete problem/capability. Avoid inflated
  claims and generic optimization titles.
- Prefer observable behavior, impact and expected results; include implementation
  clues only when useful for diagnosis. Use roughly 4–6 short sections when helpful.
  Do not paste ADRs, task breakdowns, commit history or full test logs into feedback.
- Bugs describe environment, trigger, actual/expected outcome and completion criteria.
  Feature requests explain pain, proposed capability, interaction and behavior impact.
  Experience feedback describes use, friction, impact and desired experience without
  inventing a technical root cause.

## Metadata and external writes

The existing remote default status is the Chinese translation `待处理`.
Cross-product posts use at least `WIKI` and `Workshop`. Add relevant existing tags
only: their Chinese translations include `移动端` (mobile), `性能` (performance),
`兼容性` (compatibility) and `界面与交互` (interface and interaction).

A drafting request authorizes drafting only. Before any remote creation/update,
show the complete final title, board, status, tags and Markdown body so the action
is concrete and reviewable. Obtain explicit authorization for that exact write;
respect authorization already supplied in the session. If authorization is missing,
ask in the conversation whether to publish the shown post or keep the draft.
Do not use an optional-input tool as a permission workaround, mutate first, or
submit a superseded draft after the user asks for changes.

After authorization, prefer the available Quackback `create_post` or actual update
tool with the reviewed content/metadata. If no update tool exists, state that
limitation rather than pretending it can update a post; use an alternative only
when the user authorizes it. If MCP is unavailable, do not silently substitute
raw REST or browser writes. Read the resulting post back to verify title, body,
board, status and tags before reporting success.

## Final review

Confirm the category/board, precise scope/title, concise current problem,
traceable measurements, observable acceptance criteria, and requested locale.
Keep existing remote metadata exact without making Chinese the default post
language. Publish only the authorized concrete draft, then verify its readback.
