import { describe, expect, it } from 'vitest';

import {
  parseWorkshopBootstrapAdminCliArgs,
  readWorkshopBootstrapAdminConfig,
  WORKSHOP_BOOTSTRAP_ADMIN_ENVIRONMENT_VARIABLE,
} from './bootstrap-admin';

const publisherId = `pub_v1_${'a'.repeat(32)}`;

describe('Workshop administrator bootstrap CLI', () => {
  it('parses explicit Preview and Production dry-run/apply commands', () => {
    expect(parseWorkshopBootstrapAdminCliArgs([
      '--environment',
      'preview',
      '--target',
      publisherId,
    ])).toEqual({
      apply: false,
      environment: 'preview',
      targetPublisherId: publisherId,
    });
    expect(parseWorkshopBootstrapAdminCliArgs([
      '--environment',
      'production',
      '--target',
      publisherId,
      '--apply',
    ])).toEqual({
      apply: true,
      environment: 'production',
      targetPublisherId: publisherId,
    });
  });

  it('rejects missing, duplicate, and non-publisher targets', () => {
    for (const args of [
      ['--target', publisherId],
      ['--environment', 'preview'],
      ['--environment', 'development', '--target', publisherId],
      ['--environment', 'preview', '--target', '123456789012345678'],
      ['--environment', 'preview', '--target', publisherId, '--target', publisherId],
    ]) {
      expect(() => parseWorkshopBootstrapAdminCliArgs(args)).toThrow(/Usage:/u);
    }
  });

  it('preserves the legacy environment-only bootstrap entrypoint', () => {
    expect(readWorkshopBootstrapAdminConfig({
      [WORKSHOP_BOOTSTRAP_ADMIN_ENVIRONMENT_VARIABLE]: publisherId,
    })).toEqual({ targetPublisherId: publisherId });
  });
});
