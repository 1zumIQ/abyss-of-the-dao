import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

const root = 'packages/catalog-preferences/src';

export default {
  packageEntries: {
    // Preference contracts and storage migration are browser-safe; the provider, hooks and preference views are client code.
    runtimeKind: (_key, target) => target.includes('/src/client/') || target.includes('/src/ui/') ? 'client' : 'browser-safe',
    toId: 'capability-directory',
    grouping: 'directory',
  },
  allowedEdges: {
    'catalog-preferences.client': [
      'catalog-preferences.domain',
      'catalog-preferences.migration',
      'content.versioning',
      'i18n.core',
    ],
    'catalog-preferences.ui': [
      'catalog-preferences.client',
      'catalog-preferences.migration',
      'http.origins',
      'i18n.core',
      'i18n.react',
      'i18n.routing',
      'ui.account-settings-dialog',
      'ui.button',
      'ui.cn',
      'ui.diagnostics',
      'ui.textarea',
      'ui.toast',
    ],
    'catalog-preferences.domain': [
      'content.character.domain',
      'content.versioning',
      'schema.versioned-envelope',
    ],
    'catalog-preferences.migration': [
      'content.versioning',
      'http.origins',
      'schema.versioned-envelope',
    ],
  },
  srcTopLevelRoots: [root],
  strictSourceRoots: [root],
} satisfies WorkspaceBoundaries;
