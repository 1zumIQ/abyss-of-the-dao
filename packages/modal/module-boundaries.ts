import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    runtimeKind: (key) => key.startsWith('./embed/protocol/')
      || key === './escape' || key === './layout' || key === './messages'
      ? 'browser-safe' : 'client',
    toId: (key) => `modal.${key.slice(2).replaceAll('/', '.')}`,
    idMap: {
      './embed/protocol/messages': 'modal.embed.protocol',
    },
    skip: (key) => key.endsWith('.css'),
    grouping: 'directory',
  },
  privateAreas: [
    { id: 'modal.styles', sourceRoot: 'packages/modal/src/styles.css', runtimeKind: 'browser-safe' },
    { id: 'modal.cover-motion', sourceRoot: 'packages/modal/src/vertical-cover/cover-motion.ts', runtimeKind: 'browser-safe' },
  ],
  allowedEdges: {
    'modal.embed.protocol': ['schema.versioned-envelope'],
    'modal.embed.ui.frame-host': ['modal.embed.protocol'],
    'modal.embed.ui.modal-bridge': ['modal.embed.protocol'],
    'modal.embed.ui.status': ['modal.embed.ui.modal-bridge', 'modal.frame', 'ui.state-panel'],
    'modal.embed.ui.theme-bootstrap': ['modal.embed.protocol'],
    'modal.entry': ['modal.layout', 'modal.frame', 'modal.media', 'modal.vertical-cover', 'modal.messages'],
    'modal.frame': ['modal.escape', 'modal.messages'],
    'modal.lore': ['modal.frame', 'modal.messages', 'modal.cover-motion'],
    'modal.media': ['modal.frame', 'modal.layout', 'modal.messages'],
    'modal.portrait-controls': ['modal.frame', 'modal.media', 'modal.messages'],
    'modal.vertical-cover': ['modal.layout', 'modal.media', 'modal.cover-motion'],
  },
  entryFamilies: {
    'i18n-core-entry-family': ['modal.messages', 'modal.portrait-controls'],
    'i18n-react-entry-family': ['modal.entry', 'modal.frame', 'modal.lore', 'modal.media', 'modal.portrait-controls'],
  },
  srcTopLevelRoots: ['packages/modal/src'],
  strictSourceRoots: ['packages/modal/src'],
} satisfies WorkspaceBoundaries;
