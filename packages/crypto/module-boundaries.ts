import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // Every operation runs in browsers, Workers and servers. The fallback libraries stay behind
    // the operation that needs them, so a capability probe never pulls them into a bundle.
    // Machine-secret comparison authenticates server requests with node:crypto.
    runtimeKind: (key) => key === './secret' ? 'server' : 'browser-safe',
    // The native test handle is a test-support entry, which only unit tests may import.
    skip: (key) => key.startsWith('./testing/'),
    grouping: 'file',
  },
  testSupportEntries: [
    {
      id: 'crypto.test.native-subtle',
      entryFile: 'packages/crypto/testing/native-subtle.ts',
      importPath: '@daoyuan/crypto/testing/native-subtle',
    },
  ],
  allowedEdges: {
    'crypto.ed25519': ['crypto.errors', 'crypto.native'],
    'crypto.ed25519-keys': ['crypto.errors'],
    'crypto.p256': ['crypto.errors', 'crypto.native'],
    'crypto.sha256': ['crypto.errors', 'crypto.native'],
  },
  srcTopLevelRoots: ['packages/crypto/src'],
  strictSourceRoots: ['packages/crypto/src'],
} satisfies WorkspaceBoundaries;
