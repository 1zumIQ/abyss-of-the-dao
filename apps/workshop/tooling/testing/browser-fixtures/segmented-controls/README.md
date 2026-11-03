# Segmented control geometry fixture

Run from the repository root:

```sh
pnpm exec tsx apps/workshop/tooling/testing/browser-fixtures/segmented-controls/preview.ts
```

Open the printed loopback URL. For a desktop browser panel, add `?viewport=390`
to render a real mobile iframe viewport. Omit `viewport` when setting the
browser viewport directly.

The fixture compiles the current Workshop global stylesheet and renders real
components without control-style overrides:

- The disabled `ReviewDecisionForm` appears first. Change the sample width and
  select either tab to check equal heights when only one label wraps.
- Standalone and mobile-menu `DirectorySortControl` share the same selected
  sort, so their indicator insets can be compared. The menu variant follows
  its production mobile media query.
- `MarkdownViewTabs` and compact `DirectoryScopeFilters` demonstrate ordinary
  text tabs and nested scope selection.

The width slider constrains each sample. Add `locale=zh` for Chinese or
`root=20` for enlarged root text; these can be combined with `viewport`.
English and the browser's default root size are the defaults. Review
submissions are disabled.

Shared text tabs should fill the same track height despite differing line
counts. Icon indicators should use the same inset on both axes while their
mobile buttons retain the shared touch-target size. Geometry belongs to
`packages/ui/src/styles/segmented.css`; this fixture only arranges the samples.
