import { describe, expect, it } from 'vitest';

import {
  formatWorkshopRoleGrantOutcome,
  parseWorkshopRoleGrantCliArgs,
} from './grant-role';

const publisherId = `pub_v1_${'a'.repeat(32)}`;

describe('Workshop operator role grant CLI', () => {
  it('parses a fixed-role package command and defaults to dry run', () => {
    expect(parseWorkshopRoleGrantCliArgs([
      '--role',
      'moderator',
      '--environment',
      'preview',
      '--target',
      publisherId,
    ])).toEqual({
      apply: false,
      environment: 'preview',
      role: 'moderator',
      targetPublisherId: publisherId,
    });
    expect(parseWorkshopRoleGrantCliArgs([
      '--role',
      'admin',
      '--environment',
      'production',
      '--target',
      publisherId,
      '--apply',
    ])).toEqual({
      apply: true,
      environment: 'production',
      role: 'admin',
      targetPublisherId: publisherId,
    });
  });

  it('rejects operator-supplied actor, reason, and ambiguous arguments', () => {
    for (const args of [
      ['--role', 'admin', '--environment', 'preview', '--target', publisherId, '--actor', 'x'],
      ['--role', 'admin', '--environment', 'preview', '--target', publisherId, '--reason', 'x'],
      ['--role', 'publisher', '--environment', 'preview', '--target', publisherId],
      ['--role', 'admin', '--environment', 'development', '--target', publisherId],
      ['--role', 'admin', '--environment', 'preview', '--target', 'discord-id'],
      ['--role', 'admin', '--environment', 'preview', '--target', publisherId, '--apply', '--apply'],
    ]) {
      expect(() => parseWorkshopRoleGrantCliArgs(args)).toThrow(/Usage:/u);
    }
  });

  it('formats dry-run and applied outcomes without inventing an actor', () => {
    expect(formatWorkshopRoleGrantOutcome('preview', {
      changed: false,
      mode: 'dry-run',
      mutationId: null,
      publisherId,
      reason: 'Privileged CLI role grant',
      role: 'admin',
      roles: ['admin'],
      securityRevision: 3,
      status: 'active',
    })).toEqual([
      'Workshop operator role grant dry run.',
      'Environment: preview',
      `Target: ${publisherId}`,
      'Role: admin',
      'Status: active',
      'Resulting roles: admin',
      'Security revision: 3',
      'Mutation ID: none',
    ]);
    expect(formatWorkshopRoleGrantOutcome('production', {
      changed: true,
      mode: 'applied',
      mutationId: '0198a111-2222-7333-8444-555555555551',
      publisherId,
      reason: 'Privileged CLI role grant',
      role: 'moderator',
      roles: ['moderator'],
      securityRevision: 4,
      status: 'active',
    })[0]).toBe('Workshop operator role grant completed.');
  });
});
