import type { WorkspaceFrozenFixtures } from '../../tooling/verification/frozen-fixtures/workspaces.ts';

export default {
  codecs: {
    'packages/auth/src/wiki/dpop-consumer/redis/attempt-repository.ts':
      'DPoP attempt state v2 (created/completed variants)',
    'packages/auth/src/wiki/external-embed/redis/attempt-repository.ts':
      'external embed attempt state v2 (created/completed variants)',
    'packages/auth/src/contracts/browser-flow.ts':
      'redirect result and pending redirect current-only v2, error response v2',
    'packages/auth/src/contracts/browser-session.ts':
      'session response v2+legacy, broadcast current-only v2',
    'packages/auth/src/contracts/discord-navigation.ts': 'start request/response v1',
    'packages/auth/src/contracts/dpop-consumer.ts': 'DPoP consumer 7 codec v2',
    'packages/auth/src/contracts/embed-cookie-probe.ts': 'cookie probe request/response v1',
    'packages/auth/src/contracts/external-auth/messages.ts': 'external Auth host and frame messages v2',
    'packages/auth/src/contracts/external-auth/workshop-recovery.ts': 'workshop recovery v1 variants',
    'packages/auth/src/contracts/external-embed-auth.ts': 'external Auth attempt HTTP messages v2',
  },
} satisfies WorkspaceFrozenFixtures;
