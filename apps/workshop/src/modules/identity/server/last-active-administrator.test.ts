import { describe, expect, it } from 'vitest';

import { removesActiveWorkshopAdministrator } from './last-active-administrator';

describe('Workshop last-active-administrator policy', () => {
  it.each([
    {
      label: 'revokes the active admin role',
      before: { status: 'active' as const, hasAdminRole: true },
      after: { status: 'active' as const, hasAdminRole: false },
    },
    {
      label: 'bans an active administrator',
      before: { status: 'active' as const, hasAdminRole: true },
      after: { status: 'banned' as const, hasAdminRole: true },
    },
  ])('detects a transition that $label', ({ before, after }) => {
    expect(removesActiveWorkshopAdministrator({ before, after })).toBe(true);
  });

  it.each([
    {
      label: 'grants admin',
      before: { status: 'active' as const, hasAdminRole: false },
      after: { status: 'active' as const, hasAdminRole: true },
    },
    {
      label: 'revokes a role from a banned administrator',
      before: { status: 'banned' as const, hasAdminRole: true },
      after: { status: 'banned' as const, hasAdminRole: false },
    },
    {
      label: 'changes a non-admin status',
      before: { status: 'active' as const, hasAdminRole: false },
      after: { status: 'banned' as const, hasAdminRole: false },
    },
  ])('does not classify a transition that $label', ({ before, after }) => {
    expect(removesActiveWorkshopAdministrator({ before, after })).toBe(false);
  });
});
