# Design system

Wiki and Workshop share one design language. Equivalent elements look and behave
alike in both apps, while each page arranges them to suit its task. This page records
where each decision lives and the conventions new pages follow. Complete feature UI,
state, styles and tests follow their App or package owner. Shared primitives stay
in UI, common content-detail and iframe lifecycle in Modal, and dedicated page
behavior stays with its App feature, as the
[capability boundaries](./capability-package-boundaries.md) define.

## Sources of truth

| Decision | Owner |
| --- | --- |
| Colors, status tones, spacing, type, radius and shadow scales, light/dark values | `packages/ui/src/styles/tokens.css` |
| Web fonts and their slices | `packages/ui/src/styles/fonts.css` and `packages/ui/src/fonts`, both generated (see [Web fonts](#web-fonts)) |
| Tailwind utility names for those tokens (`bg-success`, `text-sm`, `rounded-md`), the theme variant (`dark:`) and the state variants shared components use (`data-checked:`, `data-disabled:`, `data-horizontal:`, `data-vertical:`) | `packages/ui/src/styles/tailwind-theme.css` |
| Control geometry and variants (Button, Input, Select, Badge, Dialog) | `packages/ui/src/components/*` |
| Segmented controls (text, icon and scope switches) | `packages/ui/src/styles/segmented.css` |
| Disclosures (collapsible groups) | `packages/ui/src/styles/disclosure.css` |
| Press feedback for buttons and toggles, icon swaps, count ticks, and enter and exit motion for popovers, dropdown menus, selects and checkbox marks | `packages/ui/src/styles/motion.css` |
| Favorite control of the Wiki and Workshop (the ribbon on a card, the round star on a page or dialog) | `@daoyuan/ui/favorite-button` and `packages/ui/src/styles/favorite-button.css`; each app keeps its own favorites |
| Mobile filter sheet chrome, section labels and choice chips | `@daoyuan/ui/filter-sheet` and `packages/ui/src/styles/drawer.css` |
| Fullscreen image lightbox (navigation, swipes, transitions, chrome) | `@daoyuan/ui/image-lightbox` and `packages/ui/src/styles/image-lightbox.css`; a surface sets its own values through the `--lightbox-*` variables |
| Neutral section headings, panels, rows, notices, feedback, drop targets and pagination | `@daoyuan/ui`; remaining neutral pieces in `@daoyuan/workshop-client` (`primitives.css`, `/static-ui`, `/shell/*`) are migration sources |
| Application page frame and configured header/navigation | `@daoyuan/workshop-client` renders the frame; the App composition supplies navigation, search and notification slots |
| Feature layout (gallery, dashboard table, review diff, editor panes) | The owning App feature or capability stylesheet, colocated with its state/UI/tests |
| Wiki catalog result states | `apps/wiki/src/shared/shell/CatalogResultsState.tsx` and its stylesheet; use the panel modifier when the notice needs its own surface |

Both apps import `@daoyuan/ui/tailwind-theme.css` and `@daoyuan/ui/tokens.css`, so a
shared component renders identically in each. Apps do not override shared component
geometry or token values; change the shared owner instead. Workshop's document styles and
layout widths (`--workshop-max`, `--workshop-reading`, `--workshop-gutter`) are in
`@daoyuan/workshop-client/base.css`, which `globals.css` and the package fixtures import.

Dropdown menu actions, checkboxes, radio choices and submenu triggers share their
row geometry in `@daoyuan/ui/dropdown-menu`. MobileShell uses those same components
and sets the `--menu-item-*` density properties on its menu surface, so custom
content such as collapsible version choices inherits the same text, icon and
spacing sizes. Custom rows reuse these components instead of styling raw Radix
items independently; icon-only actions keep their own control layout.

## Mobile top bar

`@daoyuan/ui/mobile-shell` gives every control a fixed home by role, so the
title stays on the bar's centre on every page:

| Slot | Holds | Register with |
| --- | --- | --- |
| Lead (one control) | A page's back link, else a host session's close control, else the brand mark | `MobileShellTopBarBack`, `MobileShellSession` |
| Title and status line | The page title, then one line of state: the page's own (autosave) before the session's (Tavern connection) | `MobileShellChrome` `title`, `MobileShellStatus`, `MobileShellSession` `status` |
| Tools (two controls) | The page's one tool (search or an issues trigger), then the menu | `MobileShellChrome` `search`, `MobileShellTopBarTool`, `MobileShellChrome` `menu` |
| Dock, above the tab bar | The page's task as labelled actions, one of them primary: create, pick a file, save, confirm, retry | `MobileShellDock` with `MobileShellDockAction` |
| Float, beside the dock | Back to top, after scrolling | `MobileShell` `scrollToTop`, which shows `ScrollTopButton`; the desktop gallery uses that button too |

Both sides of the bar keep two controls' width, so a long title ends in an
ellipsis instead of moving. When a back link holds the lead, the session's
command becomes the first menu row. Tasks never go into the bar; give them
words in the dock. Pages reserve `--mobile-shell-float-clearance` below the
tab bar's clearance so the dock never covers the last content.

## Tokens

- **Surfaces:** `--bg` < `--panel-soft` < `--panel` < `--panel-raised`; `--popover` for
  floating layers. Borders use `--line`, `--line-strong`, and `--line-gold` only for
  selected or brand emphasis.
- **Text:** `--text`, `--text-muted` for supporting copy, `--text-faint` for tertiary
  metadata.
- **Gold** is reserved for the brand, primary actions, the current selection and focus.
- **Flat surfaces.** Every surface is a flat token fill. No gradient washes, gloss or sheen
  highlights, inset glows, glass blur or metallic gold; gold is one flat `--gold` or
  `--gold-bright`. Depth is a hairline plus one soft shadow, and a featured or selected frame
  is a hairline, never a glow.
- **Motion:** `--ease-out` for entrances, reveals and colour; `--ease-spring` (a small
  overshoot) for lifts, presses and toggles; `--duration-fast/base/slow` (140/220/420ms).
  Content cards lift 0.25rem on the spring; skeletons pulse in one flat tone. Pressed controls go down in
  `--motion-press` and spring back with `--motion-release`, to `--press-scale` for text controls and rows
  or `--press-scale-icon` for icon-only ones; both scales are 1 under reduced motion. Button and Toggle
  already do this, so their consumers add no press rule.
  Everything except colour changes and fades stops under `prefers-reduced-motion`. Feedback motion runs only when the reader acts: a transition, or a
  class the action sets and the animation's end clears. A keyframe on a rendered state (a checked
  box, an open panel) replays whenever the browser shows that element again, on hydration and
  each time a styled scroll region remeasures, so a resize would replay it on every frame.
- **Motion cost:** entrances, reveals and lifts animate only `opacity`, `transform`, `translate`,
  `scale` and `rotate`. One other property in a keyframe, `transform-origin` and `clip-path`
  included, takes the whole animation off the compositor; set a static origin beside the animation
  instead. The lead banner's wipe is the one exception. Regions keep their horizontal box while they
  enter, because modals and grids measure it. Virtualized grids set `data-scrolling` while the
  reader scrolls, and card hover rules exclude it, so cards passing under a resting pointer stay
  flat. On a document load the site entrance owns all content motion and the page's own reveal
  settles at once.
- **Status tones:** `--success`, `--warning`, `--error`, `--info`, each with a `-soft`
  surface.
- **Scales:** `--space-1…16` (0.25rem steps), `--text-xs…2xl`, `--radius-sm…xl/full`,
  `--shadow-sm/md/lg`. The radius steps derive from `--radius`, so the light theme's larger
  base widens every step; it also softens shadows through the same names.

## Web fonts

Both apps show Noto Sans SC and Noto Serif SC from one stylesheet, `@daoyuan/ui/fonts.css`. The files
are Google's glyphs, unchanged, regrouped so that a page loads the few files its text needs. Google
slices by how often characters occur across the whole web, which cost a gallery screen about 50 files.

| Slice | Holds |
| --- | --- |
| `latin` | Latin letters, digits and punctuation |
| `marks`, `symbols` | Every other character that is not an ideograph, shown by built-in text or not |
| `gallery` | One file per family: the characters every version's gallery cards and controls show |
| `lore`, `fortune`, `common` | Ideographs other built-in text uses, by surface, then by frequency |
| `rest` | Every other ideograph Google serves, for text people write |

A missing character never disappears: it loads another slice. Regenerate after a game version adds
many characters, with [uv](https://docs.astral.sh/uv/) installed:

```bash
pnpm -s --filter @daoyuan/wiki font-corpus | uv run packages/ui/tooling/fonts/slice_fonts.py
```

`tokens.css` owns the font stacks; `fonts.css` declares only the faces they name.
`GalleryFontPreload` (`@daoyuan/ui/font-preload`) starts the gallery's files with the document,
because its cards render after hydration. Render it on gallery pages only: a preload in a shared
layout would also reach the embeds.

## Feedback motion

| When | Use |
| --- | --- |
| A control's icon changes with its state (Copy to Copied) | `IconSwap` (`@daoyuan/ui/icon-swap`): both icons stay mounted and cross-fade |
| A filter or search changes a count | `ChangingCount` (`@daoyuan/ui/changing-count`); the first count stays still |
| Short text follows the reader's selection, such as the fortune detail | Key it by the selection and play `c-tick-in` |
| A collapsible group opens | `c-disclosure`, which moves its content in through `::details-content`; closing hides it at once, so its links leave the tab order |
| An action finishes or fails | A toast; updating it by `id` with another tone replays its icon |

A card that opens one destination is a target as a whole: its title's link covers the card, and other
links in it sit above that link, as on the Lore category cards.

## Shape

The house shape is soft and round:

| Element | Radius |
| --- | --- |
| Single-line controls: buttons, inputs, selects, segmented controls, toggles, badges, chips | `--radius-full` (capsule; icon-only controls are circles) |
| Notices, list items inside panels, menu and select items, textareas | `--radius-md` |
| Cards, panels, row lists, popovers and menus | `--radius-lg` |
| Dialogs, sheets and page-level side panels | `--radius-xl` |

Shared components already carry these shapes; pages do not restate them. A multi-line
field (textarea, or an input group with a block addon) uses `--radius-md` instead of the
capsule.

## Segmented controls

Compact switches between a few views, sections or filters use a segmented control: a capsule
track on the page background with a gold pill on the current option, never underline tabs
or square button groups. Use `.c-segmented` with `.c-segmented__item` children; the current
item is marked by `aria-current="page"` (links), `aria-pressed` (buttons), `aria-selected`
(tabs) or `data-state="on"` (toggle items). Icon-only switches use `.c-icon-segment`, whose
indicator slides between options. All of them read the `--segment-*` tokens.

Each row uses the shared control height. An option's hit area spans its row and meets its
neighbours. `.c-segmented--fill` fills the container and shares space equally where possible,
keeping each short label and its count together. A crowded track scrolls horizontally.
Add `.c-segmented--wrap` to move whole options to a new row when all must stay visible.
For long phrases such as review decisions, also use `.c-segmented--wrap-labels` to allow
breaks between words. A word can split if it exceeds the entire row. Pages do not
restate option geometry.

## Side panels

`SideDrawer` (`@daoyuan/ui/side-drawer`, Base UI) is the one right-side panel; Workshop
applies its surface through `WorkshopSideDrawerContent` (`compact`, `default`, `wide`).
Compose its trigger and close parts with `render`. Links inside it stay links and close
the drawer through its open state, not a Close part.

## Mobile filter sheets

`FilterSheet` owns the shared bottom sheet surface, heading, scrollable body,
safe-area footer and close action. Bottom drawers span the viewport width and
meet its bottom edge. Features supply their own controls and keep their existing
selection state and URL rules. The drawer library loads when a sheet first opens;
footer actions close it through `onOpenChange`, without importing `@daoyuan/ui/drawer`.

Choose controls for the content: short single choices use segments; longer
single choices use Select; multiple selections use labelled choice chips.
Gallery separates basic, realm and faction facets with accessible tabs and
searches large faction groups without discarding selections. Lore uses searchable
category and entry panes. Fortune categories use a count grid, while Workshop
combines type segments with theme chips. Bulk actions affect only their labelled
group. Keep headings and their bulk actions on one row whenever they fit, omit
redundant per-category metadata, and let compact filters determine their own
height. Keep completion and reset actions outside scrolling results.

## Disclosures

Collapsible groups use `<details class="c-disclosure">`: one chevron summary that reaches the touch
target height, and the mobile control height in mobile layouts. `c-disclosure--boxed` frames a group
that stands alone, such as a card manifest Entry Group or an entry's raw JSON; the plain one separates
groups inside a form. Opening moves the content in; a group rendered open stays still, and closing is immediate.
`c-disclosure__body` holds the content with the frame's padding. A group in an entry preview states what
it holds beside its name before it opens; that `Fold` stays with the previews in
`@daoyuan/release-presentation/ui/client/entry-preview`, which Registry's release pages and Review share.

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

Neutral badges (`secondary`, `outline`) carry a gold hairline and status badges a border in
their own tone, matching the Wiki's tag chips.

Each capability owns the mapping from its business facts (package type, workflow stage,
availability, finding severity) to neutral variants. The current
`@daoyuan/workshop-client/static-ui` badge tones are a migration source for those mappings;
UI owns the variants themselves, not a shared business-policy catalog. Pages reuse
the owning mapping instead of choosing a variant independently: Review owns the decision tone
used by its hero and decision card, Release Presentation owns the badges of an entry preview (its kind
and switch) shared by Registry's release views and Review, and Administration owns account status.

## Workshop page anatomy

- **Frame:** `l-container l-page` gives the content width, end spacing and one compact
  1rem rhythm between the header and every section; the header adds no bottom padding of
  its own. Single-task forms add `l-container--reading`.
- **Header:** `PageIntro` (server-safe) or `LandingPageIntro` (registers the mobile top
  bar). `landing` hides the repeated title on mobile; `mobileHidden` hides the whole header
  when the top bar carries its title and actions. Loading routes use `PageIntroSkeleton`.
- **Management pages:** review and administration render through `ManagementPage`, which
  owns the header and the management tabs (a segmented control of links).
- **Sections:** `SectionHead` / `c-section-head` for titled sections with actions;
  `c-panel` for grouped content; `c-rowlist` with `__main`, `__title`, `__name`, `__id`
  and `__actions` for record lists; `ListPager` / `c-list-pagination` below lists.
- **Controls:** `@daoyuan/ui` Button, Input, NativeSelect and Badge. Links that look like
  buttons use `Button asChild`; dense card actions use the compact `sm` and `icon-sm` sizes.
  Module stylesheets select shared controls by `data-slot`/`data-variant` only for task layout,
  such as a card's action row or a badge over a cover image. `c-input` is the server-safe twin
  of Input.

## Draft editor

The draft editor is a workspace: a sticky sidebar for the draft and its sections beside
one section at a time. Editor owns this feature UI, state, styles and tests together.
The current `packages/editor/src/authoring/ui/editor/editor.css` is its migration
source; each section's stylesheet keeps only its own layout. Workshop composes the
configured editor page and supplies its route/Auth/operation bindings.

- **Section frame:** every section root is `c-ed-section` (the 1rem rhythm) and opens with
  `SectionHead`; help hints go in `titleExtras`, save feedback and counts in `actions`.
- **Panels:** `c-panel` with one compact editor density (`--ed-panel-padding`); sections
  do not set their own panel padding.
- **Current item:** the current sidebar section and the selected row of any editor list
  (entries, styles, opening presets) share gold text on `--gold-soft`, like the Workshop
  menu and the Wiki's lore directory.
- **Disclosures:** the shared `c-disclosure` and `c-disclosure--boxed` (see Disclosures).
- **Image drop targets:** `c-dropzone`, with `c-dropzone__icon` for the gold glyph.
- **Findings beneath a field or file:** `FieldIssueList`, coloured by severity; findings
  for a whole entry use `Notice`.

## Feedback states

| State | Pattern |
| --- | --- |
| Loading | Route `loading.tsx` with `PageIntroSkeleton` and `c-skeleton` blocks of the final layout |
| Whole page empty | `c-empty` with title, description and actions |
| Section empty | `c-empty-note` |
| Explanation or callout | `c-workshop-notice` (`Notice` for icon, title and action) with `data-tone` |
| Result of an action | `c-feedback-text` with `data-tone` (`success`, `warning`, `error`), announced with `aria-live` or `role="alert"`; toasts for transient confirmations |
| Route failure | `RouteErrorScreen`; unavailable, access and whole-page states use `StatePanel` |

`StatePanel` owns layout only. Failures set `tone="error"`; other states keep the
neutral tone, so gold appears only on the primary action. Actions are standard Buttons
passed without a wrapper, in the order `default`, `outline`, `ghost`; diagnostics go in
`details` as `DiagnosticsDisclosure`, whose upload opt-in is the settings
`SettingsToggleRow`.

## Responsive and interaction rules

- A desktop directory and its results surface share `--grid-sidebar-gutter`
  from `@daoyuan/ui/live-grid-reflow.css`. Let the page shell stretch short
  results into its remaining space; avoid a second viewport height calculation
  in the empty state. On mobile the shell already reserves space for navigation.
- Breakpoints: mobile below 40rem, desktop from 64rem; between them components flex.
  Mobile bounds use viewport or root-relative units.
- In mobile layouts ordinary controls share `--control-block-size-mobile`
  (`2.25rem`, or 36 CSS px at a 16px root): buttons, fields, selects, form rows
  and overlay actions. Mobile top-bar actions, search controls, menu rows and
  quick toggles share `--navigation-control-size-mobile` (`2.5rem`, or 40 CSS px).
  Mobile segmented tracks use the same navigation token, including text, icon
  and directory scope controls. Measure their outer track; text options fill
  the remaining height inside its padding and borders, and their hit areas cover
  the whole track. Menu rows may grow to accommodate enlarged text. Bottom
  navigation keeps its own icon-and-label layout. Pages do not restate these sizes.
  `--touch-target-min-size` remains available to components that explicitly expand
  their hit region, such as compact dialog close buttons, help hints and inline
  toggles through `.c-touch-target`, without changing their layout box. It is not
  a universal minimum for segmented options and does not reinstate their removed
  44px expansion. Row actions stretch to the row width.
- Focus is always visible: a 0.125rem `--gold-bright` outline, or `Highlight` in forced
  colors. Do not remove outlines without an equivalent ring.
- Selection uses `aria-pressed` for toggles, `aria-selected` for tabs and
  `aria-current="page"` for links, and all of them share the same visual state.

Neutral text/Markdown/code-input controls shared by authoring and notification
management belong to UI. Editor and Notifications own their respective business
forms, state and services. Notifications must not import Editor: Wiki consumes
Notifications, so even a management-only Editor entry would pull Domain/Rules into
Wiki's workspace dependency closure. The neutral text, Markdown and CSS code editors
and the Markdown view tabs are in `@daoyuan/ui` (`/text-code-editor`,
`/text-code-editor/markdown`, `/markdown-view-tabs`) with their tests.
