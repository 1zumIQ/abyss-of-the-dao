# Design system

Wiki and Workshop share one design language. Equivalent elements look and behave
alike in both apps, while each page arranges them to suit its task. This page records
where each decision lives and the conventions new pages follow.

## Sources of truth

| Decision | Owner |
| --- | --- |
| Colors, status tones, spacing, type, radius and shadow scales, light/dark values | `packages/ui/src/styles/tokens.css` |
| Tailwind utility names for those tokens (`bg-success`, `text-sm`, `rounded-md`, `dark:`) | `packages/ui/src/styles/tailwind-theme.css` |
| Control geometry and variants (Button, Input, Select, Badge, Dialog) | `packages/ui/src/components/*` |
| Workshop page frame, headers, panels, rows, notices, feedback and pagination | `apps/workshop/src/modules/shell/ui/primitives.css` and `modules/shell/{static-ui,ui}` |
| Task-specific layout (dashboard table, review diff, editor panes) | The owning module's stylesheet |

Both apps import `@daoyuan/ui/tailwind-theme.css` and `@daoyuan/ui/tokens.css`, so a
shared component renders identically in each. Apps do not override shared component
geometry or token values; change the shared owner instead. Workshop's `globals.css`
adds only layout widths (`--workshop-max`, `--workshop-reading`, `--workshop-gutter`).

## Tokens

- **Surfaces:** `--bg` < `--panel-soft` < `--panel` < `--panel-raised`; `--popover` for
  floating layers. Borders use `--line`, `--line-strong`, and `--line-gold` only for
  selected or brand emphasis.
- **Text:** `--text`, `--text-muted` for supporting copy, `--text-faint` for tertiary
  metadata.
- **Gold** is reserved for the brand, primary actions, the current selection and focus.
- **Status tones:** `--success`, `--warning`, `--error`, `--info`, each with a `-soft`
  surface.
- **Scales:** `--space-1…16` (0.25rem steps), `--text-xs…2xl`, `--radius-sm…xl/full`,
  `--shadow-sm/md/lg`. The light theme widens radii and softens shadows through the same
  names.

## Status tones

Badges, notices and feedback text use one tone per meaning:

| Tone | Meaning | Examples |
| --- | --- | --- |
| `success` | Completed or available | Published, approved, checks passed, available |
| `info` | Waiting or in progress | Awaiting review, validating, publishing |
| `warning` | Needs attention, not failed | Warning findings, stale results, awaiting retry |
| `destructive` / `error` | Failed, rejected or blocked | Rejected, publication failed, unlisted, banned |
| `outline` | Neutral metadata | Counts, versions, drafts, flags |
| `secondary` / `default` | Categories | Package type: MOD `secondary`, DLC `default` |

Workshop's `modules/shell/ui/badge-tones.ts` maps recurring facts (package type,
availability, finding severity) to these variants; use it instead of choosing a variant
per page.

## Workshop page anatomy

- **Frame:** `l-container l-page` gives the content width, section rhythm and end
  spacing. Single-task forms add `l-container--reading`.
- **Header:** `PageIntro` (server-safe) or `LandingPageIntro` (registers the mobile top
  bar). `landing` hides the repeated title on mobile; `mobileHidden` hides the whole header
  when the top bar carries its title and actions. Loading routes use `PageIntroSkeleton`.
- **Management pages:** review and administration render through `ManagementPage`, which
  owns the header and the management tabs (`c-segmented` with `aria-current="page"`).
- **Sections:** `SectionHead` / `c-section-head` for titled sections with actions;
  `c-panel` for grouped content; `c-rowlist` with `__main`, `__title`, `__name`, `__id`,
  `__meta` and `__actions` for record lists; `ListPager` / `c-list-pagination` below lists.
- **Controls:** `@daoyuan/ui` Button, Input, NativeSelect and Badge in client components;
  `c-button`, `c-input`, `c-select` and `c-badge` are their server-safe twins with the same
  geometry and variants.

## Feedback states

| State | Pattern |
| --- | --- |
| Loading | Route `loading.tsx` with `PageIntroSkeleton` and `c-skeleton` blocks of the final layout |
| Whole page empty | `c-empty` with title, description and actions |
| Section empty | `c-empty-note` |
| Explanation or callout | `c-workshop-notice` (`Notice` for icon, title and action) with `data-tone` |
| Result of an action | `c-feedback-text` with `data-tone`, announced with `aria-live` or `role="alert"`; toasts for transient confirmations |
| Route failure | `RouteError`; unavailable areas use `StatePanel` |

## Responsive and interaction rules

- Breakpoints: mobile below 40rem, desktop from 64rem; between them components flex.
  Mobile bounds use viewport or root-relative units.
- In mobile layouts ordinary controls share `--control-block-size-mobile`; anything a
  finger must hit reaches `--touch-target-min-size`. Row actions stretch to the row width.
- Focus is always visible: a 0.125rem `--gold-bright` outline, or `Highlight` in forced
  colors. Do not remove outlines without an equivalent ring.
- Selection uses `aria-pressed` for toggles and `aria-current="page"` for links, and both
  share the same visual state.
