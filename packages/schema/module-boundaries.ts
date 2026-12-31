import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // Workshop's deployment-environment parsing and the canonical JSON hash
    // identity run on the server; the remaining primitives are browser-safe.
    runtimeKind: (key) => key === './workshop-runtime-environment' || key === './canonical-json-identity'
      ? 'server'
      : 'browser-safe',
    grouping: 'file',
  },
  allowedEdges: {
    'schema.canonical-cursor': ['schema.base64', 'schema.canonical-json'],
    'schema.canonical-json': ['schema.text'],
    'schema.canonical-json-identity': ['schema.canonical-json'],
    'schema.workshop-runtime-environment': ['schema.origin', 'schema.runtime-environment'],
  },
  entryFamilyTargets: {
    'schema-entry-family': [
      'schema.base64',
      'schema.canonical-cursor',
      'schema.canonical-json',
      'schema.canonical-json-identity',
      'schema.deep-freeze',
      'schema.json-member',
      'schema.json-pointer',
      'schema.markdown-nesting',
      'schema.origin',
      'schema.owned-bytes',
      'schema.platform-provider',
      'schema.runtime-environment',
      'schema.text',
      'schema.versioned-envelope',
      'schema.workshop-runtime-environment',
    ],
  },
  strictSourceRoots: ['packages/schema/src'],
} satisfies WorkspaceBoundaries;
