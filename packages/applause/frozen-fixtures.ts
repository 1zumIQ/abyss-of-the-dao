import type { WorkspaceFrozenFixtures } from '../../tooling/verification/frozen-fixtures/workspaces.ts';

export default {
  codecs: {
    'packages/applause/src/protocol/applause-embed-messages.ts': 'applause host/embed flat v2 + v3',
    'packages/applause/src/protocol/wire-codecs.ts':
      'applause weekly/ranking/postRequest/postResponse/error current-only v3',
    'packages/applause/src/client/quota.ts': 'quota session and broadcast current-only v4',
    'packages/applause/src/server/redis/testing/account-day-state.ts':
      'account-day legacy tuple + v2',
  },
} satisfies WorkspaceFrozenFixtures;
