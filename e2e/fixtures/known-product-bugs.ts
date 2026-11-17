import { test } from '@playwright/test';

/**
 * Open product bugs a spec reproduces. Each marked test is expected to fail
 * where the bug occurs, and fails loudly ("expected to fail") once it is fixed,
 * so the mark cannot outlive the bug. Remove the mark with the fix.
 */
const bugs = {
  // Dev only: vinext's react-canary shim rewrites `import { addTransitionType,
  // startTransition, … } from 'react'` in packages/previewer/src/ui/components/
  // LocalPreviewEntryContentDiff.tsx to `virtual:vinext-react-canary`, whose
  // `export * from "react"` exposes no named exports in the browser graph.
  workshopLocalPreviewDevCrash: {
    applies: () => !process.env.PLAYWRIGHT_BASE_URL,
    reason: "Product bug: /workshop/configurations throws \"virtual:vinext-react-canary does not provide an export named 'startTransition'\" under pnpm dev",
  },
  // The redesigned facts panel wraps a long alias list onto a second line, but
  // the optimistic shell reserves one line, so the summary grows on handoff.
  optimisticFactsAliasRow: {
    applies: () => true,
    reason: 'Product bug: the optimistic modal reserves a one-line alias row; a wrapping alias list makes the real summary taller on handoff',
  },
} as const;

export function expectKnownProductBug(bug: keyof typeof bugs): void {
  const { applies, reason } = bugs[bug];
  test.fail(applies(), reason);
}
