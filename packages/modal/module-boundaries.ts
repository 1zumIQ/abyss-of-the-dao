import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    runtimeKind: (key) => key === './escape' || key === './layout' || key === './messages'
      ? 'browser-safe' : 'client',
    toId: (key) => `modal.${key.slice(2).replaceAll('/', '.')}`,
    skip: (key) => key.endsWith('.css'),
    grouping: 'directory',
  },
  privateAreas: [
    { id: 'modal.styles', sourceRoot: 'packages/modal/src/styles.css', runtimeKind: 'browser-safe' },
    { id: 'modal.cover-motion', sourceRoot: 'packages/modal/src/vertical-cover/cover-motion.ts', runtimeKind: 'browser-safe' },
  ],
  allowedEdges: {
    'modal.cover-motion': ['effect-kit.ports'],
    'modal.embed.ui.frame-host': ['effect-kit.react', 'embed.host', 'embed.protocol', 'modal.frame'],
    'modal.embed.ui.modal-bridge': ['embed.protocol'],
    'modal.embed.ui.status': ['modal.embed.ui.modal-bridge', 'modal.frame', 'ui.state-panel'],
    'modal.embed.ui.theme-bootstrap': ['embed.protocol'],
    'modal.entry': ['modal.layout', 'modal.frame', 'modal.media', 'modal.vertical-cover', 'modal.messages'],
    'modal.entry-info': ['modal.frame', 'modal.messages', 'ui.button', 'ui.image-client', 'ui.package-cover-tone', 'ui.popover'],
    'modal.frame': ['modal.escape', 'modal.layout', 'modal.messages'],
    'modal.lore': ['modal.frame', 'modal.messages', 'modal.cover-motion', 'effect-kit.run', 'ui.reduced-motion', 'ui.use-media-query'],
    'modal.media': ['effect-kit.react', 'modal.frame', 'modal.layout', 'modal.messages', 'ui.reduced-motion'],
    'modal.portrait-controls': ['effect-kit.react', 'modal.frame', 'modal.media', 'modal.messages', 'effect-kit.ports', 'effect-kit.run'],
    'modal.vertical-cover': ['effect-kit.react', 'modal.layout', 'modal.media', 'modal.cover-motion', 'effect-kit.run', 'ui.reduced-motion'],
  },
  entryFamilies: {
    'i18n-core-entry-family': ['modal.messages', 'modal.portrait-controls'],
    'i18n-react-entry-family': ['modal.entry', 'modal.entry-info', 'modal.frame', 'modal.lore', 'modal.media', 'modal.portrait-controls'],
  },
  strictSourceRoots: ['packages/modal/src'],
} satisfies WorkspaceBoundaries;
