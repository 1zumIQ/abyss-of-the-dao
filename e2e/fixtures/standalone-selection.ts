import { readdirSync } from 'node:fs';
import { basename, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';

// These specs only use setContent or servers owned by their own fixtures.
// Mixed suites such as modal-layout-parity still need the application server.
const standaloneSpecs = new Set([
  'changelog-virtualization.spec.ts',
  'fortune-category-contrast.spec.ts',
  'notification-dismiss.spec.ts',
  'notification-poll-images.spec.ts',
  'shared-markdown-layout.spec.ts',
  'shared-mobile-shell.spec.ts',
  'shared-toast.spec.ts',
  'stable-feedback-layout.spec.ts',
  'wiki-modal-overlays.spec.ts',
  'workshop-directory-reorder.spec.ts',
  'workshop-entry-layout.spec.ts',
  'workshop-layout-overflow.spec.ts',
  'workshop-local-preview-inspector.spec.ts',
  'workshop-sidebar-reflow.spec.ts',
]);

export function onlySelectsStandaloneFixtures(arguments_: string[], testDirectory: string): boolean {
  // Playwright treats tokens after -- as custom arguments, not file filters.
  if (arguments_[0] !== 'test' || arguments_.includes('--')) return false;

  let selectors: string[];
  try {
    ({ positionals: selectors } = parseArgs({
      args: arguments_.slice(1),
      allowPositionals: true,
      // Recognize common narrowing/output options. Unknown CLI/UI modes keep
      // the normal server; this helper never changes Playwright's selection.
      options: {
        config: { type: 'string', short: 'c' },
        project: { type: 'string', multiple: true },
        grep: { type: 'string', short: 'g' },
        'grep-invert': { type: 'string' },
        workers: { type: 'string', short: 'j' },
        reporter: { type: 'string' },
        output: { type: 'string' },
        timeout: { type: 'string' },
        retries: { type: 'string' },
        'repeat-each': { type: 'string' },
        shard: { type: 'string' },
        headed: { type: 'boolean' },
        list: { type: 'boolean' },
      },
    }));
  } catch {
    return false;
  }
  if (!selectors.length) return false;

  const paths = selectors.map((selector) => selector.replace(/:\d+(?::\d+)?$/u, ''));
  if (paths.some((path) => !standaloneSpecs.has(basename(path)) || /[\\^$*+?()[\]{}|]/u.test(path))) {
    return false;
  }

  // Even a literal-looking CLI path is a case-insensitive regex in Playwright.
  // Check every possible file match so a nested or similarly named route spec
  // cannot silently lose its server. Extra non-test matches only retain startup.
  const patterns = paths.map((path) => new RegExp(path, 'i'));
  const matches = readdirSync(testDirectory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => resolve(entry.parentPath, entry.name))
    .filter((path) => patterns.some((pattern) => pattern.test(path)));
  return matches.length > 0 && matches.every((path) => standaloneSpecs.has(relative(testDirectory, path)));
}
