import type { WorkspaceFrozenFixtures } from '../../tooling/verification/frozen-fixtures/workspaces.ts';

export default {
  codecs: {
    'packages/workshop-governance/src/administration/domain/cleanup.ts':
      'cleanup lists (current-only page projections; shipped bytes rejected), shipped reprocess replies, v1 command and audit codecs',
    'packages/workshop-governance/src/administration/domain/contracts.ts':
      'card manifest administration response v1',
    'packages/workshop-governance/src/identity/domain/administration.ts':
      'publisher administration audit v1 (publisher detail responses are current-only page projections; shipped bytes rejected)',
    'packages/workshop-governance/src/identity/domain/audit.ts': 'security audit v1 variants',
    'packages/workshop-governance/src/identity/server/config.ts':
      'identity keyring/publisher key v1 (through public readers)',
    'packages/workshop-governance/src/moderation/domain/release-contracts.ts':
      'yank/restore commands, HTTP responses and audit v1',
    'packages/workshop-governance/src/moderation/domain/release-governance.ts':
      'governance response v1 (current-only page projection; shipped bytes rejected)',
  },
} satisfies WorkspaceFrozenFixtures;
