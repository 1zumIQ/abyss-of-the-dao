// @vitest-environment node

import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Pages under `(route-modal)` are the backgrounds of route modals, which open
 * on the `/modal/**` transport. vinext keeps a background's page leaf across
 * that navigation and nothing between the group's layout and the leaf: a
 * segment `layout.tsx`, `loading.tsx`, `not-found.tsx`, `error.tsx` or
 * `template.tsx` there is dropped when the modal route commits. The page then
 * remounts under the open modal (the Gallery lost its search results and
 * scroll window) or loses what the file rendered (the rankings boards lost
 * their header, shell and chrome). A background page therefore owns its
 * shell, its checks and its loading boundary itself.
 * `e2e/modal-background-identity.spec.ts` holds the behaviour in a browser.
 */

const groupDir = fileURLToPath(new URL('../../../src/app/[locale]/(route-modal)', import.meta.url));
const SEGMENT_FILE = /^(?:layout|loading|not-found|error|template)\.tsx?$/u;

/**
 * Segment files that predate this rule under a page not yet checked in a
 * browser: a share landing composes its own background, and its boundaries
 * render its own failures. Remove an entry with its file, never add one.
 */
const UNVERIFIED = new Set(['share/error.tsx', 'share/not-found.tsx']);

function segmentFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    // The slot's own tree is the modal, not a background.
    if (entry.isDirectory()) return entry.name === '@modal' ? [] : segmentFiles(path);
    return SEGMENT_FILE.test(entry.name) ? [relative(groupDir, path)] : [];
  });
}

describe('route modal background routes', () => {
  it('put no segment file between the group layout and a background page', () => {
    const files = segmentFiles(groupDir).filter((file) => file !== 'layout.tsx' && !UNVERIFIED.has(file));
    expect(files).toEqual([]);
  });

  it('lists only unverified files that still exist', () => {
    const files = new Set(segmentFiles(groupDir));
    expect([...UNVERIFIED].filter((file) => !files.has(file))).toEqual([]);
  });
});
