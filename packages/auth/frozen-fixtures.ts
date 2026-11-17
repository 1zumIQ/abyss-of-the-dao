import type { WorkspaceFrozenFixtures } from '../../tooling/verification/frozen-fixtures/workspaces.ts';

export default {
  codecs: {
    'packages/auth/src/wiki/dpop-consumer/redis/attempt-repository.ts':
      'DPoP attempt state v2 (created/completed variants)',
    'packages/auth/src/wiki/embed-session/redis/grant-repository.ts':
      'embed grant legacy scalar + v1',
    'packages/auth/src/wiki/external-embed/redis/attempt-repository.ts':
      'external embed attempt state v2 (created/completed variants)',
    'packages/auth/src/contracts/browser-flow.ts':
      'result/channel and pending redirect current-only v2, embed bootstrap legacy + v2, error response v2',
    'packages/auth/src/contracts/browser-session.ts':
      'session response v2+legacy, broadcast current-only v2',
    'packages/auth/src/contracts/discord-navigation.ts': 'start request/response v1',
    'packages/auth/src/contracts/dpop-consumer.ts': 'DPoP consumer 7 codec v2',
    'packages/auth/src/contracts/embed-cookie-probe.ts': 'cookie probe request/response v1',
    'packages/auth/src/contracts/external-embed-auth.ts': 'external embed 6 codec v2',
    'packages/auth/src/contracts/workshop-auth-recovery.ts': 'workshop recovery v1 variants',
  },
} satisfies WorkspaceFrozenFixtures;
