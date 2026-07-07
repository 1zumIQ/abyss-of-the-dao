# Daoyuan term summary generation design

Status: locked for implementation
Date: 2026-07-07

This spec is the source of truth for generating and curating short summaries used by the Daoyuan Tavern term widget popover. If implementation details conflict with this document, update the spec first or stop for product clarification.

This document extends the term-index contract from `docs/superpowers/specs/2026-07-05-daoyuan-tavern-term-widget-embed-design.md` and the script publishing contract from `docs/superpowers/specs/2026-07-07-daoyuan-term-widget-script-release-design.md`.

## Background

The Tavern widget popover renders `TermRecord.summary` from the generated term index. Today character summaries are derived from existing character fields through `characterCardSummary()`, while lore summaries are derived from the category and first meaningful raw text line.

Some current summaries are good and should be preserved when they already behave like compact wiki summaries. Example:

```text
苏灿灿 -> 天命中二病少女
```

Other summaries are too long, too implementation-like, too private, or too revealing for a lightweight popover. The popover should be an entry point, not the complete detail surface. Complete spoiler-rich content belongs behind the iframe modal.

The new workflow must create a version-controlled summary layer under `data/`, support an LLM-backed generation step through an OpenAI-compatible API, and later let `build:script` generate term indexes from those curated summaries.

## Goals

1. Provide one short summary for every enabled character and lore term record in every concrete version.
2. Keep each final summary within the popover's two-line height.
3. Treat the popover summary as public, non-spoilery wiki text.
4. Preserve good existing summaries when they are already concise, concrete, and safe.
5. Generate summaries with a reusable script framework.
6. Use an OpenAI-compatible Chat Completions API with Daoyuan-prefixed environment variables.
7. Keep the fixed system prompt as the first model message to improve prompt-cache reuse.
8. Store generated summaries in version-controlled files under `data/term-summaries/`.
9. Track `sourceHash`, `promptVersion`, model metadata, quality diagnostics, and locked manual entries.
10. Provide a `--no-llm` baseline mode that snapshots current term-index summaries in the target data format.
11. Keep the Phase 0 baseline commit separate from later LLM rewrites and build-pipeline changes.
12. Make the later `build:script` integration strict: no missing summaries, no stale summaries, and no silent fallback.
13. Provide default mock-based tests plus an explicit opt-in provider test for the configured OpenAI-compatible service.

## Non-Goals

- Do not call the LLM from browser runtime code.
- Do not call the LLM from `build:script`.
- Do not send Tavern chat text, user messages, or third-party page content to the model.
- Do not expand the popover into a full detail view.
- Do not replace the iframe modal as the complete spoiler/detail surface.
- Do not silently truncate final LLM summaries to fit the limit.
- Do not make the Phase 0 baseline a quality-cleaned result. It is an audit snapshot of current behavior.
- Do not change `build:script`, `src/widget/term-index.ts`, or public script assets in Phase 0.
- Do not make ordinary tests, `pnpm build`, or `pnpm lint` connect to an LLM provider.
- Do not globally load `.env` into the Next.js app, widget runtime, `build:script`, or default Jest environment for this feature.

## Summary Contract

The final popover summary is a compact wiki-style description.

It must answer at least one of:

- what the character or term is
- what role it has in the world
- what system or concept it belongs to
- what practical meaning the lore entry has

It must not be a generic sentence saying that a page exists.

Good examples:

```text
苏灿灿 -> 天命中二病少女
境界 -> 修士修为阶位体系，涵盖炼气至大乘等层级。
机遇 -> 角色获得机缘与付出代价的叙事机制。
```

Bad examples:

```text
境界 -> 关于境界体系的说明。
机遇 -> 机遇相关的内容。
炼丹炼器 -> 炼丹炼器体系介绍。
```

The bad examples are not useful because they only expand the title. They do not add real wiki value.

## Spoiler Boundary

The summary must be safe to show before the user opens the iframe modal.

Allowed character content:

- public identity
- public title
- public faction or affiliation
- world, realm, or broad cultivation status
- visible role or archetype
- non-critical personality or presentation when it is already public-facing

Forbidden character content:

- hidden identity
- secret allegiance
- relationship truth
- story outcome
- fate twist
- private or sexual detail
- content whose point is to be discovered in the modal

Allowed lore and mechanism content:

- what concept the entry names
- what broad system it belongs to
- what high-level purpose it serves in the setting
- concrete but non-exhaustive examples when they fit the length limit

Forbidden lore and mechanism content:

- complete formulas
- full rule algorithms
- prompt instructions
- variable templates
- code-like snippets
- exact hidden trigger logic
- spoiler-level conclusions

The model may read full source text to understand the entry, but it must not reproduce detail-only content in the summary.

## Length And UI Limits

Final summaries must satisfy both data and UI limits:

- maximum Unicode character count: `36`
- no newlines
- no Markdown
- no HTML
- no template syntax
- no forced category prefix such as `境界体系 ·`

The widget UI should also clamp `.summary` to two rendered lines. The data limit is the primary contract; the CSS clamp is a last visual guard.

The 36-character limit applies to the summary text only. The term title, kind badge, and action button are separate popover UI.

## Data Files

Summaries are stored by concrete Daoyuan version:

```text
data/term-summaries/v49.json
data/term-summaries/v50.json
data/term-summaries/v51.json
data/term-summaries/v52.json
```

There is no separate `latest` summary file. `latest` continues to resolve through `DEFAULT_VERSION_KEY`.

Each file owns both character and lore summaries for that version.

Top-level schema:

```ts
type TermSummaryFile = {
  schemaVersion: 1;
  version: 'v49' | 'v50' | 'v51' | 'v52';
  promptVersion: number;
  maxSummaryChars: 36;
  generatedAt: string;
  records: Record<string, TermSummaryRecord>;
};
```

Record key format:

```text
character:<canonical name>
lore:<category>:<entry id>
```

Record schema:

```ts
type TermSummaryRecord = {
  kind: 'character' | 'lore';
  title: string;
  summary: string;
  sourceHash: string;
  promptVersion: number;
  model: string | null;
  generatedBy: 'no-llm-baseline' | 'llm' | 'manual';
  locked?: boolean;
  copiedFrom?: 'v49' | 'v50' | 'v51' | 'v52';
  updatedAt: string;
  qualityIssues: TermSummaryQualityIssue[];
};
```

Example:

```json
{
  "schemaVersion": 1,
  "version": "v52",
  "promptVersion": 1,
  "maxSummaryChars": 36,
  "generatedAt": "2026-07-07T00:00:00.000Z",
  "records": {
    "character:苏灿灿": {
      "kind": "character",
      "title": "苏灿灿",
      "summary": "天命中二病少女",
      "sourceHash": "sha256:...",
      "promptVersion": 1,
      "model": null,
      "generatedBy": "no-llm-baseline",
      "locked": true,
      "updatedAt": "2026-07-07T00:00:00.000Z",
      "qualityIssues": []
    },
    "lore:境界体系:10": {
      "kind": "lore",
      "title": "境界",
      "summary": "修士修为阶位体系，涵盖炼气至大乘等层级。",
      "sourceHash": "sha256:...",
      "promptVersion": 1,
      "model": "openai-compatible-model",
      "generatedBy": "llm",
      "updatedAt": "2026-07-07T00:00:00.000Z",
      "qualityIssues": []
    }
  }
}
```

## Source Hash

`sourceHash` must be stable across versions when the semantic input is identical. It must not include the concrete version, generated timestamps, image URLs, app origins, asset origins, route URLs, or term-index publication metadata.

Character hash input:

```text
name
aliases
enabled
description
identity
position
appearance
personality
ability
deeds
affiliation
gender
world
realm
realmTier
rawText
```

Lore hash input:

```text
id
category
title
keys
enabled
sourceComment
rawText
```

The hash format is:

```text
sha256:<hex digest>
```

If any hash input changes, the summary is stale and must be regenerated or manually re-approved.

Locked entries are not exempt from stale checks. A locked stale entry is a hard failure in strict validation, because the human-approved wording may no longer match the source.

## Quality Issues

Every record includes `qualityIssues`.

For Phase 0 baseline records, `qualityIssues` is diagnostic only and does not block file generation.

For final LLM or manual records, `qualityIssues` must be an empty array.

Supported issue names:

```ts
type TermSummaryQualityIssue =
  | 'empty_summary'
  | 'over_max_chars'
  | 'contains_newline'
  | 'contains_markdown_or_html'
  | 'contains_template_syntax'
  | 'contains_system_prompt_text'
  | 'possibly_sensitive_or_spoiler'
  | 'looks_like_title_expansion'
  | 'vague_wiki_summary'
  | 'repeats_title_without_value';
```

Static quality checks should be conservative. `possibly_sensitive_or_spoiler` means the summary deserves review; it does not claim perfect spoiler detection.

Conservative trigger examples:

- NSFW or private-detail terms
- template syntax such as `{{...}}` or `<%...%>`
- prompt-like strings such as `系统强制指令`
- high-risk spoiler words such as hidden identity, true identity, secretly, puppet, behind the scenes, or equivalent Chinese phrases
- unusually long summaries
- direct title expansion with no added substance

## Prompt Source

The prompt must live in a dedicated source file:

```text
scripts/term-summary-prompt.ts
```

It exports:

```ts
export const TERM_SUMMARY_PROMPT_VERSION = 1;
export const TERM_SUMMARY_SYSTEM_PROMPT = `...`;
```

The fixed system prompt must be the first message in every LLM request.

When the prompt changes, increment `TERM_SUMMARY_PROMPT_VERSION`. Any record with an older `promptVersion` is stale in strict validation.

Phase 0 `--no-llm` baseline records also store the current prompt version. They are still marked with `generatedBy: "no-llm-baseline"`.

## LLM API Contract

The generator uses OpenAI-compatible Chat Completions:

```text
POST {DAOYUAN_OPENAI_BASE_URL}/v1/chat/completions
```

Required environment variables:

```text
DAOYUAN_OPENAI_API_KEY
DAOYUAN_OPENAI_BASE_URL
DAOYUAN_OPENAI_MODEL
```

Optional environment variable:

```text
DAOYUAN_OPENAI_REASONING_EFFORT=xhigh
DAOYUAN_OPENAI_DISABLE_RESPONSE_FORMAT=1
```

`DAOYUAN_OPENAI_REASONING_EFFORT` defaults to `xhigh` when unset. It is sent as the OpenAI-compatible `reasoning_effort` request field.

Default request shape:

```json
{
  "model": "...",
  "temperature": 0.2,
  "reasoning_effort": "xhigh",
  "messages": [
    { "role": "system", "content": "fixed system prompt" },
    { "role": "user", "content": "{single record JSON}" }
  ],
  "response_format": { "type": "json_object" }
}
```

If `DAOYUAN_OPENAI_DISABLE_RESPONSE_FORMAT=1`, omit `response_format` for providers that do not support JSON mode.

The assistant response must parse as a JSON object with exactly one output field:

```json
{
  "summary": "..."
}
```

## Per-Record LLM Input

The generator sends one record per model request.

Dynamic user input is structured JSON:

```json
{
  "version": "v52",
  "kind": "character",
  "title": "苏灿灿",
  "terms": ["苏灿灿"],
  "publicContext": {
    "affiliation": "散修",
    "gender": "女",
    "world": "玄天界",
    "realm": "..."
  },
  "existingSummary": "天命中二病少女",
  "fullDetailSource": "..."
}
```

For characters, `publicContext` may include:

```text
aliases
affiliation
gender
world
realm
realmTier
identity
position
```

For lore, `publicContext` may include:

```text
category
keys
sourceComment
```

`existingSummary` is the current baseline or prior generated summary. The prompt allows the model to return it unchanged when it is already short, concrete, and safe.

`fullDetailSource` may contain the full `rawText`. It is for understanding only. The model must not copy private details, spoiler details, prompt instructions, template code, or complete rule logic into the output.

## Generation Command

Add the package script:

```json
{
  "scripts": {
    "generate:term-summaries": "tsx scripts/generate-term-summaries.ts",
    "test:term-summaries:provider": "DAOYUAN_TEST_OPENAI_PROVIDER=1 NODE_OPTIONS=--experimental-vm-modules jest --runInBand --runTestsByPath scripts/generate-term-summaries.provider.test.ts"
  }
}
```

Supported commands:

```bash
pnpm generate:term-summaries --no-llm
pnpm generate:term-summaries --all --no-llm
pnpm generate:term-summaries --version v52 --no-llm
pnpm generate:term-summaries --all
pnpm generate:term-summaries --version v52
```

`pnpm generate:term-summaries --no-llm` is an alias for all concrete versions in Phase 0.

Supported options:

```text
--all
--version <v49|v50|v51|v52>
--no-llm
--concurrency <number>
--force
--force-locked
--dry-run
--only-missing
--ignore-existing-summaries
```

Target selection:

- `--all` processes all concrete versions.
- `--version` processes exactly one concrete version.
- `--no-llm` without `--all` or `--version` processes all concrete versions.
- LLM mode should require either `--all` or `--version` to avoid accidental full paid runs.

Default LLM processing:

- process missing records
- process stale `sourceHash`
- process stale `promptVersion`
- process records with non-empty `qualityIssues`
- skip locked records unless `--force-locked` is present
- reuse identical cross-version records before calling the model

`--force` reruns all unlocked records in the selected target.

`--force-locked` allows locked records to be rewritten.

`--dry-run` prints records that would change and reasons for change, then exits without writing.

`--only-missing` processes only missing records and does not refresh stale records.

`--ignore-existing-summaries` runs generation without consulting prior `data/term-summaries/*.json` records or the current term-index baseline summary. In this mode the generator:

- passes an empty string as `existingSummary`
- does not skip because of prior valid, locked, manual, or LLM records
- does not reuse cross-version prior records
- does not seed incremental output files from prior summary files

Runtime output:

- CLI runs print one terminal line per processed term record.
- Each line includes version, processed count, total count, action, kind, title, summary, write status, changed count, and skipped count.
- The command keeps the final per-version summary line after all records in that version complete.
- The output must not include API keys, request headers, raw prompts, raw model responses, or full source text.

Incremental writing:

- Non-dry CLI runs write `data/term-summaries/<version>.json` incrementally after each processed record.
- The file must remain valid formatted JSON after every incremental write.
- Existing records for the same version may be seeded into the in-progress file so a failed long run preserves previous reviewable summaries.
- `--dry-run` never writes incremental files.

## Environment Loading

The generator and opt-in provider test may load environment variables from the project `.env` file.

This loading is scoped to Node tool entrypoints only:

```text
scripts/generate-term-summaries.ts
scripts/generate-term-summaries.provider.test.ts
```

The `.env` loader must not be installed globally for the application or Jest process. It must not change behavior for:

```text
next dev
next build
pnpm build:script
pnpm test
pnpm lint
widget runtime code
```

Required provider variables remain:

```text
DAOYUAN_OPENAI_API_KEY
DAOYUAN_OPENAI_BASE_URL
DAOYUAN_OPENAI_MODEL
```

The implementation may parse `.env` with a small local helper or a dependency, but API keys and other loaded secrets must never be written to generated summary files, test snapshots, logs, or error output.

## Phase 0 Baseline

Phase 0 creates the first version-controlled summary files without using an LLM:

```bash
pnpm generate:term-summaries --no-llm
```

It writes:

```text
data/term-summaries/v49.json
data/term-summaries/v50.json
data/term-summaries/v51.json
data/term-summaries/v52.json
```

The Phase 0 summary source is exactly the current `buildTermIndex()` output:

```text
current TermRecord.summary -> data/term-summaries/<version>.json records[id].summary
```

Do not implement a new extraction rule for baseline summaries. The purpose is to preserve current popover behavior as an auditable raw snapshot.

Phase 0 record metadata:

```json
{
  "model": null,
  "generatedBy": "no-llm-baseline"
}
```

Phase 0 does not fail on content-quality issues. It only requires:

- valid file schema
- stable record ids
- current `sourceHash`
- prompt version
- diagnostic `qualityIssues`

Phase 0 must not modify:

```text
scripts/build-script-assets.ts
src/widget/term-index.ts
public/scripts/prod/latest/term-index/*.json
```

Phase 0 commit scope:

```text
docs/superpowers/specs/2026-07-07-daoyuan-term-summary-generation-design.md
scripts/term-summary-prompt.ts
scripts/generate-term-summaries.ts
scripts/generate-term-summaries.test.ts
scripts/generate-term-summaries.provider.test.ts
package.json
data/term-summaries/v49.json
data/term-summaries/v50.json
data/term-summaries/v51.json
data/term-summaries/v52.json
```

The test file is recommended. If implementation risk is low and tests would only duplicate existing fixture setup, the minimal acceptable Phase 0 is the generator plus generated data, but the final implementation should still have automated coverage before build integration.

Phase 0 implementation should be committed separately after verification. The intended commit should include only the spec, generator framework, prompt constants, tests, package script changes, and baseline data files. It must not include LLM-generated rewrites, build integration, or public term-index artifacts.

## LLM Generation Workflow

After the baseline commit, LLM generation updates the same files.

The script supports real provider calls, but real LLM generation is user-operated. An implementation agent must not run non-dry-run LLM generation against the configured provider unless the user explicitly asks for that action in that turn.

The generator should:

1. Load generated datasets for selected versions.
2. Build current term records using existing term-index logic.
3. Load existing `data/term-summaries/<version>.json` when present.
4. Compute `sourceHash` for each enabled term record.
5. Skip valid locked records unless forced.
6. Reuse summaries from other versions when `sourceHash`, `promptVersion`, `kind`, and `title` match.
7. Send one model request per remaining record.
8. Validate the returned summary.
9. Retry invalid outputs up to 2 times.
10. Write deterministic, sorted JSON files.

Retry behavior:

- The system prompt remains the first message.
- The retry user message includes the previous invalid summary and validation failures.
- Maximum automatic repair attempts: `2`.
- If still invalid, stop and report the failed record ids.

The generator must not partially hide failures. If any record fails after retries, the command exits non-zero and reports the affected version, id, title, and failure reason.

## Testing Contract

Default automated tests must be local and mock-based.

Default tests should cover:

- `--no-llm` baseline generation from current `buildTermIndex()` summaries
- stable `sourceHash` generation
- stale detection when semantic fields change
- `qualityIssues` detection for long text, template syntax, title expansion, and vague summary text
- Chat Completions request construction with `DAOYUAN_OPENAI_*` names
- successful mocked LLM output writing `generatedBy: "llm"`
- invalid mocked LLM output retrying at most 2 times
- locked records skipping by default
- `--force-locked` allowing locked rewrites
- record-level progress events formatting as one terminal line
- incremental writing after each processed record without touching real project data

Provider tests are allowed but must be opt-in. They are never part of ordinary `pnpm test`.

Provider test command:

```bash
pnpm test:term-summaries:provider
```

Equivalent direct command:

```bash
DAOYUAN_TEST_OPENAI_PROVIDER=1 pnpm test --runInBand --runTestsByPath scripts/generate-term-summaries.provider.test.ts
```

Provider tests must:

- load `DAOYUAN_OPENAI_API_KEY`, `DAOYUAN_OPENAI_BASE_URL`, and `DAOYUAN_OPENAI_MODEL` from the scoped environment loader
- skip unless `DAOYUAN_TEST_OPENAI_PROVIDER=1`
- use the smallest practical sample, such as one character-like input and one lore-like input
- write only to a temporary directory
- never modify `data/term-summaries/*.json`
- never run a full generation batch
- never print the API key or authorization header

Provider tests may verify that the real configured service accepts the request shape and returns parseable JSON matching `{ "summary": string }`.

## Cross-Version Reuse

The generator may reuse summaries across concrete versions.

Reuse is allowed only when all of these match:

```text
sourceHash
promptVersion
kind
title
```

If reused, the target version still gets its own record in its own file. The record may include:

```json
{
  "copiedFrom": "v51"
}
```

Locked state may be copied when the source record is locked. If a human locked a summary for identical source content, the same wording is acceptable for the identical source in another version.

Never reuse when `sourceHash` differs, even if the title is the same.

## Manual And Locked Records

Human edits are allowed in `data/term-summaries/*.json`.

Set `generatedBy` to `manual` for human-written summaries when practical.

Use:

```json
{
  "locked": true
}
```

to preserve wording across future generation runs.

Default generator behavior:

- skip locked records
- validate locked records
- hard fail if locked records are stale
- rewrite locked records only with `--force-locked`

Locked records must still satisfy final quality rules once build integration is strict.

## Build Script Integration

Phase 0 does not connect `build:script` to `data/term-summaries`.

In the later integration phase, `build:script` must read `data/term-summaries/<version>.json` and use those summaries for `TermRecord.summary`.

Strict build rules:

- every enabled character and lore record must have a summary record
- record id must match the term-index record id
- `version` must match the concrete term-index version
- `sourceHash` must be current
- `promptVersion` must match `TERM_SUMMARY_PROMPT_VERSION`
- `summary` must pass final quality validation
- `qualityIssues` must be empty
- `generatedBy: "no-llm-baseline"` is rejected unless an explicit temporary migration flag is provided
- no fallback to `characterCardSummary()` or raw lore first-line summaries

The default production path must fail fast if summaries are missing, stale, invalid, or baseline-only.

If a temporary migration flag is needed, it must be explicit and noisy. The implementation flag is:

```text
--allow-baseline-term-summaries
```

It must not be the default for `pnpm build`, release commands, or CI.

## Popover UI Integration

After strict summary data is in place, the widget popover should add a two-line clamp to `.summary`.

Expected CSS behavior:

- clamp to 2 lines
- preserve the existing compact popover layout
- do not increase popover width just to accommodate bad text
- do not rely on scroll as the primary summary overflow behavior

The UI clamp does not replace data validation.

## Validation Requirements

Phase 0 verification:

```bash
pnpm generate:term-summaries --no-llm
pnpm test --runInBand --runTestsByPath scripts/generate-term-summaries.test.ts src/widget/term-index.test.ts
pnpm exec tsc -b --pretty false
pnpm lint
```

If `scripts/generate-term-summaries.test.ts` does not exist yet in the first small implementation cut, the implementation must at least verify:

- all four `data/term-summaries/v*.json` files exist
- each enabled current term record has one baseline record
- baseline summaries equal current `buildTermIndex()` summaries
- `sourceHash` is stable
- `qualityIssues` are populated without blocking generation

LLM generation verification:

```bash
pnpm generate:term-summaries --version v52 --dry-run
pnpm test --runInBand --runTestsByPath scripts/generate-term-summaries.test.ts
pnpm exec tsc -b --pretty false
pnpm lint
```

Real provider smoke verification is optional and user-triggered:

```bash
pnpm test:term-summaries:provider
```

Do not run real provider generation as part of implementation verification unless explicitly requested.

Build integration verification:

```bash
pnpm build:script
pnpm test --runInBand --runTestsByPath src/widget/term-index.test.ts src/widget/daoyuan-term-widget.test.ts scripts/build-script-assets.test.ts
pnpm exec tsc -b --pretty false
pnpm lint
```

Full release-adjacent verification should also include the existing script publishing tests before publishing.

## Implementation Phases

### Phase 0: Spec And Baseline Snapshot

Implement:

- this spec
- `scripts/term-summary-prompt.ts`
- `scripts/generate-term-summaries.ts`
- `package.json` script
- optional but recommended generator tests
- opt-in provider test entrypoint
- baseline files for all concrete versions

Run:

```bash
pnpm generate:term-summaries --no-llm
```

Do not change `build:script` or public term-index output.

Commit this phase separately so the baseline can be reviewed as the raw current-state snapshot.

The expected Phase 0 commit message is:

```text
feat(term-summary): add baseline generator
```

### Phase 1: Human Review

Review the baseline files.

Actions:

- mark excellent summaries as `locked: true`
- manually fix obvious bad summaries when faster than LLM generation
- keep representative bad examples for prompt evaluation if helpful

`苏灿灿 -> 天命中二病少女` is an example of a summary that can be locked if the data source still matches it.

### Phase 2: LLM Generation

Run LLM generation for selected versions.

Recommended first target:

```bash
pnpm generate:term-summaries --version v52
```

Then expand to all versions when the output style is acceptable:

```bash
pnpm generate:term-summaries --all
```

LLM output must be concrete wiki summary text, not title expansion.

This phase is user-operated by default. Implementation work should provide the command and tests, not run the user's configured provider or rewrite summary data with real LLM output unless explicitly requested.

### Phase 3: Strict Build Integration

Change `build:script` and `buildTermIndex()` integration so term-index summaries come from `data/term-summaries`.

Enable strict validation and remove silent fallback.

Regenerate public script assets only in this phase.

### Phase 4: UI Clamp

Add the two-line popover summary clamp and tests for the style contract.

This can be implemented with Phase 3 if the change is small, but it is conceptually separate from data generation.

## Security And Privacy

The generator sends only project source dataset content to the configured OpenAI-compatible API. It must not send:

- Tavern chat messages
- user inputs from third-party pages
- local secrets
- environment variables
- unpublished generated files outside the selected source fields

Generated summary files must never contain API keys, base URLs, request headers, or raw model responses beyond the accepted final summary.

## Acceptance Criteria

Phase 0 is complete when:

1. This spec exists.
2. `pnpm generate:term-summaries --no-llm` writes all four version files.
3. Baseline summaries equal current term-index summaries.
4. The baseline files include `sourceHash`, `promptVersion`, `generatedBy`, `updatedAt`, and `qualityIssues`.
5. Default tests cover the generator without network access.
6. The opt-in provider test is available but skipped by default.
7. `.env` loading is scoped to the generator and opt-in provider test.
8. No `build:script`, widget term-index, or public script asset behavior changes.

The full feature is complete when:

1. LLM summaries exist for every enabled character and lore record.
2. Final summaries are at most 36 Unicode characters.
3. Final summaries are public, non-spoilery, and concrete wiki descriptions.
4. Good existing summaries can be preserved and locked.
5. `build:script` reads `data/term-summaries/*.json`.
6. `build:script` fails on missing, stale, baseline-only, or invalid summaries.
7. The popover visually clamps summaries to two lines.
8. Generated public term-index files use the curated summary data.
