import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    runtimeKind: (key) => key === './react' || key === './address' ? 'client' : key === './middleware' || key === './redirect' ? 'server' : 'browser-safe',
    grouping: 'file',
  },
  privateAreas: [
    { id: 'i18n.internal', sourceRoot: 'packages/i18n/src', runtimeKind: 'browser-safe' },
  ],
  allowedEdges: {
    'i18n.browser': ['i18n.internal'],
    'i18n.react': ['i18n.routing'],
    'i18n.address': ['i18n.browser', 'i18n.react', 'i18n.routing', 'effect-kit.run'],
    'i18n.routing': ['i18n.internal'],
    'i18n.middleware': ['i18n.internal', 'i18n.routing'],
    'i18n.redirect': ['i18n.routing'],
  },
  entryFamilies: {
    'i18n-core-entry-family': ['i18n.address', 'i18n.browser', 'i18n.internal', 'i18n.react', 'i18n.middleware', 'i18n.redirect', 'i18n.routing'],
    'i18n-browser-entry-family': ['i18n.react'],
  },
  entryFamilyTargets: {
    'i18n-core-entry-family': ['i18n.core'],
    'i18n-browser-entry-family': ['i18n.browser'],
    'i18n-react-entry-family': ['i18n.react'],
  },
  strictSourceRoots: ['packages/i18n/src'],
} satisfies WorkspaceBoundaries;
