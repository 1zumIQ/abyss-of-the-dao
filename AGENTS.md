# Responsive CSS Unit Standard

This document defines the guidelines and best practices for selecting CSS units in responsive design, particularly for mobile layouts. Hardcoded `px` units are generally prohibited for layout heights, widths, and paddings on mobile, as they fail to scale with device dimensions and root font size changes.

## 1. Unit Selection Guidelines

| Layout Dimension | Target Element Type | Recommended Unit | Rationale |
| :--- | :--- | :--- | :--- |
| **Viewport Heights** | Modal height, media caps, sliding windows | `dvh` / `vh` | Automatically adjusts when mobile browser navigation bars show/hide. |
| **Viewport Widths** | Responsive card widths, margins | `vw` / `%` | Adapts fluidly to the physical width of the device screen. |
| **Sizing Caps** | Max-widths, max-heights, fixed icons | `rem` | Scales with user font size settings (accessibility) and maintains visual balance. |
| **Spacing & Padding**| Margin, padding, grid gap, borders | `rem` | Keeps whitespace proportions matching the text size. |
| **Font Sizing** | Typography, text elements | `rem` / `em` | Essential for readability and user browser font sizing preferences. |

## 2. Best Practices

- **Never use hardcoded `px` for mobile modal width/height control**:
  Instead of `width: 430px`, use a responsive clamp or min-max combination:
  ```css
  --modal-mobile-width: min(calc(100vw - 5vw), 23.75rem);
  ```
- **Use `dvh` (Dynamic Viewport Height) for vertical layout bounds**:
  Standard `vh` does not resize when address bars expand or collapse, causing content to get cut off. `dvh` dynamically recalculates the visible area.
- **Convert fixed pixels to `rem` values**:
  Use `1rem = 16px` as the base conversion rate:
  - `20px` -> `1.25rem`
  - `380px` -> `23.75rem`
  - `36px` -> `2.25rem`
  - `2px` -> `0.125rem`
  - `1px` -> `0.0625rem`

## 3. CSS Naming Conventions (BEM & Best Practices)

To ensure CSS is maintainable, scalable, and self-documenting, we follow the **BEM (Block, Element, Modifier)** methodology alongside general CSS naming best practices.

### BEM Methodology
BEM stands for Block, Element, Modifier. It uses a strict naming convention to describe the purpose of the component and its state.

- **Block**: Standalone entity that is meaningful on its own.
  - Naming: Lowercase letters, words separated by hyphens (`-`).
  - Example: `.card`, `.nav`, `.button`.
- **Element**: A part of a block that has no standalone meaning and is semantically tied to its block.
  - Naming: Block name followed by two underscores (`__`), then the element name.
  - Example: `.card__header`, `.nav__item`, `.button__icon`.
- **Modifier**: A flag on a block or element to change appearance or behavior.
  - Naming: Block or Element name followed by two hyphens (`--`), then the modifier name.
  - Example: `.card--highlighted`, `.button--primary`, `.button__icon--large`.

### Best Practices for CSS Naming
1. **Use Semantic Names**: Name classes based on **what they are** or **what they do**, not what they look like.
   - ❌ Bad: `.red-text`, `.mt-20` (unless using a utility-first framework like Tailwind).
   - ✅ Good: `.error-message`, `.card-spacing`.
2. **Keep it Lowercase & Hyphenated**: Use lowercase letters and separate words with hyphens (kebab-case). Avoid camelCase or snake_case for general CSS (unless strictly using BEM delimiters).
   - ❌ Bad: `.navMenu`, `.nav_menu`.
   - ✅ Good: `.nav-menu`.
3. **Avoid Over-Qualifying Selectors**: Keep selectors as flat as possible. Avoid tying classes to specific HTML tags, which makes them harder to reuse.
   - ❌ Bad: `ul.nav__list > li.nav__item`.
   - ✅ Good: `.nav__list`, `.nav__item`.
4. **Namespace Components (Optional but Recommended)**: For larger projects, use a prefix to group related components or differentiate between layouts, components, and states (e.g., `l-` for layout, `c-` for component, `is-`/`has-` for state).
   - Example: `.c-card`, `.l-grid`, `.is-active`.
5. **State Classes**: Use `is-` or `has-` prefixes for global states (often toggled via JavaScript).
   - Example: `.is-active`, `.is-disabled`, `.has-error`.

### Tailwind CSS & shadcn/ui Compatibility
Since this project uses **Tailwind CSS** and **shadcn/ui**, it is crucial to ensure custom classes do not conflict with or unintentionally override utility classes.

1. **Avoid Tailwind Class Name Conflicts**: Never use custom class names that share names with Tailwind utilities (e.g., `.flex`, `.text-center`, `.bg-primary`).
2. **Use `@apply` Judiciously**: When extracting Tailwind classes into custom BEM components using `@apply`, ensure they are properly scoped to your custom BEM blocks to prevent global pollution.
3. **shadcn/ui Components**: Rely on the `cn()` utility (typically combining `clsx` and `tailwind-merge`) when passing custom classes to shadcn/ui components so that Tailwind classes merge correctly without styling conflicts.
4. **Namespace Custom Classes**: To guarantee zero conflict with Tailwind, prefer adding a specific prefix to your custom CSS blocks (e.g., `c-` for components) to clearly distinguish them from Tailwind utilities.

# Vercel Deployment Branches

- The `dev` branch is the Vercel Preview deployment branch. Push to `dev` when the intended target is the preview Vercel page.
- The `main` branch is the Vercel Production deployment branch. Pushing to `main` deploys the production Vercel page, so only push `main` when a production release is intended.

# Local Development Server

- Prefer `vercel dev` on port `3000` for local preview and browser verification.
- Before starting a development server, check whether port `3000` is already serving the project. If it is, reuse the existing server.
- Start a new `vercel dev` server on port `3000` only when nothing is already running there.

# Next.js: ALWAYS read docs before coding
 
Before any Next.js work, find and read the relevant doc in `node_modules/next/dist/docs/`. Your training data is outdated — the docs are the source of truth.

# Monorepo Architecture

- Read `docs/architecture/project-structure.md` and `docs/decisions/2026-07-16-monorepo-turborepo-multi-zone.md` before changing workspace, package, route, zone, or deployment boundaries.
- `apps/wiki`, `apps/workshop`, and `apps/scripts` are independent delivery units. Apps must not import source from another app.
- Shared runtime code belongs in `packages/*` only after at least two delivery units consume it. Cross-workspace imports must use explicit `@daoyuan/*` exports; filesystem deep imports and root barrels are prohibited.
- `tooling/*` contains non-deployed validation and development workspaces. Catalog inputs and generated data belong to `packages/catalog-data`; Widget runtime and CDN tooling belong to `apps/scripts`.
- Use `pnpm dev`, `pnpm dev:wiki`, `pnpm dev:workshop`, and `pnpm dev:scripts` for the three-zone local topology. Wiki is port 3000, Workshop 3001, and Scripts 3002.
- Workshop and Scripts are disabled unless their enable flag is exactly `true`. Vercel builds must never publish CDN assets; only explicit `release:script:*` commands may write external state.

# Embedded Script Dependencies

The embedded script (`daoyuan-term-widget`) relies on the following local runtime environments located in `third-party/`:
- **SillyTavern**: The target LLM frontend application environment.
- **JS-Slash-Runner**: A SillyTavern extension that facilitates loading and executing the embedded widget.
