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
} as const;

export function expectKnownProductBug(bug: keyof typeof bugs): void {
  const { applies, reason } = bugs[bug];
  test.fail(applies(), reason);
}
