# ADR: Record whitespace style now; decide on a formatter separately

> Status: Phase 1 implemented (`.editorconfig`). Phase 2 (formatter adoption)
> is proposed and needs owner approval before any repository-wide reformat.
>
> Date: 2026-11-13
>
> Related: [native linting](../development/native-linting.md)

## Context

The repository has no formatter and no `.editorconfig`. A 2026-11-13 survey
of about 5,600 tracked source, config and document files found two-space
indentation (four in Rust), LF line endings and trailing whitespace in only
three files: the Wrangler-generated `apps/check-ip/worker-configuration.d.ts`
and one whitespace-only blank line in each of two `.tsx` files. Hand-written
files end with a newline; one decision record that lacks it gains it on its
next edit. Generated Drizzle migration metadata and the versioned card
`source.json` exports often omit it, so they keep their tool-written bytes. Lint
runs Oxlint with tsgolint plus residual ESLint checks (custom semantic rules
and restricted-syntax policies) and the Character Creator Vue policy;
`.oxlintrc.json` disables Oxlint's default correctness set to avoid a second
recommended policy. Apart from the Vue preset's template layout rules on the
Character Creator files, no lint rule checks layout.

## Decision

1. Record the observed whitespace style in a root `.editorconfig`, which
   editors and most agents apply automatically. Generated, vendored and
   patch files are exempt (`unset`) so they keep their upstream bytes.
2. Do not add a formatter now. Adoption is Phase 2, below, and needs owner
   approval because it rewrites most files.

## Options for Phase 2

| Option | Fit with current toolchain | Cost |
|---|---|---|
| Keep `.editorconfig` only | No new tool | Layout beyond whitespace (wrapping, quotes, trailing commas) stays by convention |
| Oxc formatter (`oxfmt`) | Same toolchain and vendor as Oxlint, pinned in `tooling/verification` like Oxlint | Check its maturity, Vue and Markdown coverage, and Prettier compatibility when Phase 2 starts |
| Prettier | Mature; covers TS, Vue, CSS, Markdown, YAML | A second, slower JS tool next to Oxlint; its defaults differ from current style (for example quote choice) |
| Biome formatter | Fast, single binary | Overlaps with Oxlint as a linter; partial Vue support |
| dprint | Fast, plugin-based | Another configuration language and plugin set to own |

## Phase 2 plan (not approved)

1. Pick a formatter and configure it to match the current style, so the
   reformat diff is as small as possible. Measure the diff size (changed
   files and lines) before deciding.
2. Land the reformat as one commit when no long-lived worktree branches are
   open, and list that commit in `.git-blame-ignore-revs`.
3. Add a `format:check` task to the static gate (`check:static`) with Turbo
   inputs, and pin the formatter in `tooling/verification`.

## Consequences

- Editors stop introducing tabs, CRLF and missing final newlines.
- No existing file changes in Phase 1.
- Layout consistency beyond whitespace keeps relying on review until Phase 2.
