# ADR: Record whitespace style; no formatter

> Status: Accepted. Phase 1 is implemented (`.editorconfig`). The owner
> declined Phase 2 on 2026-11-13: no formatter and no repository-wide reformat.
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
2. Do not add a formatter or reformat the repository. The owner declined this
   on 2026-11-13; the options considered are listed below.

## Options considered

| Option | Fit with current toolchain | Cost |
|---|---|---|
| Keep `.editorconfig` only | No new tool | Layout beyond whitespace (wrapping, quotes, trailing commas) stays by convention |
| Oxc formatter (`oxfmt`) | Same toolchain and vendor as Oxlint, pinned in `tooling/verification` like Oxlint | Check its maturity, Vue and Markdown coverage, and Prettier compatibility when Phase 2 starts |
| Prettier | Mature; covers TS, Vue, CSS, Markdown, YAML | A second, slower JS tool next to Oxlint; its defaults differ from current style (for example quote choice) |
| Biome formatter | Fast, single binary | Overlaps with Oxlint as a linter; partial Vue support |
| dprint | Fast, plugin-based | Another configuration language and plugin set to own |

## Consequences

- Editors stop introducing tabs, CRLF and missing final newlines.
- No existing file changes in Phase 1.
- Layout beyond whitespace (wrapping, quotes, trailing commas) stays by convention and review.
