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
