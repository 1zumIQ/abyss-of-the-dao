import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');

function productionSources(paths: readonly string[]): string[] {
  return execFileSync('git', [
    '-C',
    root,
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
    '--',
    ...paths,
  ], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)
    .filter((file) => existsSync(join(root, file)))
    .filter((file) => /\.[cm]?[jt]sx?$/u.test(file))
    .filter((file) => !/\.(?:test|spec)\.[cm]?[jt]sx?$/u.test(file));
}

function source(file: string): string {
  return readFileSync(join(root, file), 'utf8');
}

function filesContaining(files: readonly string[], value: string): string[] {
  return files.filter((file) => source(file).includes(value)).sort();
}

describe('Workshop policy ownership', () => {
  const workshopSources = productionSources(['apps/workshop/src']);
  const markdownPolicySources = productionSources([
    'apps/workshop/src',
    'packages/catalog/src/embed/protocol/workshop-dymod',
  ]);

  it('keeps package mutation authorization in the identity domain entry', () => {
    expect(filesContaining(
      workshopSources,
      'hasWorkshopPackageMutationCapability',
    )).toEqual([
      'apps/workshop/src/modules/assets/server/drizzle-persistence.ts',
      'apps/workshop/src/modules/authoring/server/current-draft-source.ts',
      'apps/workshop/src/modules/authoring/server/drizzle-draft-write.ts',
      'apps/workshop/src/modules/authoring/server/drizzle-persistence.ts',
      'apps/workshop/src/modules/authoring/server/rejected-revision.ts',
      'apps/workshop/src/modules/identity/domain/authorization.ts',
      'apps/workshop/src/modules/validation/server/drizzle-persistence.ts',
    ]);
    for (const file of workshopSources) {
      const value = source(file);
      expect(value).not.toMatch(
        /\bfunction\s+(?:canAccessPackage|canSubmitPackage|canCreateRevision)\b/u,
      );
      if (
        file !== 'apps/workshop/src/modules/identity/domain/authorization.ts'
        && value.includes('hasWorkshopPackageMutationCapability')
      ) {
        expect(value).toContain("from '@/modules/identity/domain'");
        expect(value).not.toContain('@/modules/identity/domain/authorization');
      }
    }
  });

  it('keeps package-type review authorization in the identity domain entry', () => {
    expect(filesContaining(
      workshopSources,
      'WorkshopReviewCapability',
    )).toEqual([
      'apps/workshop/src/modules/identity/domain/authorization.ts',
      'apps/workshop/src/modules/publication/server/publication-review-authorization.ts',
      'apps/workshop/src/modules/review/domain/publication-policy.ts',
      'apps/workshop/src/modules/review/server/drizzle-persistence.ts',
      'apps/workshop/src/modules/review/server/legacy-publication.ts',
      'apps/workshop/src/modules/review/server/publication-request-service.ts',
      'apps/workshop/src/modules/review/server/transport.ts',
    ]);
    expect(filesContaining(
      workshopSources,
      'reviewCapabilityByPackageType',
    )).toEqual([
      'apps/workshop/src/modules/identity/domain/authorization.ts',
    ]);
    for (const file of workshopSources) {
      const value = source(file);
      if (
        file !== 'apps/workshop/src/modules/identity/domain/authorization.ts'
        && value.includes('WorkshopReviewCapability')
      ) {
        expect(value).toContain("from '@/modules/identity/domain'");
        expect(value).not.toContain('@/modules/identity/domain/authorization');
      }
    }
  });

  it('keeps the last-active-administrator invariant in one identity server module', () => {
    expect(filesContaining(
      workshopSources,
      'wouldRemoveLastActiveWorkshopAdministrator',
    )).toEqual([
      'apps/workshop/src/modules/identity/server/drizzle-publisher-administration.ts',
      'apps/workshop/src/modules/identity/server/drizzle-rbac-persistence.ts',
      'apps/workshop/src/modules/identity/server/last-active-administrator.ts',
    ]);
    expect(filesContaining(workshopSources, 'countActiveAdmins')).toEqual([]);
    const rawInvariantQueries = workshopSources.filter((file) => {
      const value = source(file);
      return value.includes('count(*)::integer')
        && value.includes("eq(workshopRoleGrants.role, 'admin')");
    });
    expect(rawInvariantQueries).toEqual([
      'apps/workshop/src/modules/identity/server/last-active-administrator.ts',
    ]);
  });

  it('keeps the Markdown external-link allowlist in the shared Dymod protocol', () => {
    expect(filesContaining(
      markdownPolicySources,
      'isSafeWorkshopMarkdownExternalLink',
    )).toEqual([
      'apps/workshop/src/modules/dymod/server/archive-closure.ts',
      'apps/workshop/src/modules/dymod/server/content-compiler.ts',
      'apps/workshop/src/modules/validation/server/rules/resource-analysis.ts',
      'packages/catalog/src/embed/protocol/workshop-dymod/markdown-link-policy.ts',
      'packages/catalog/src/embed/protocol/workshop-dymod/transport-verifier.ts',
    ]);
    expect(filesContaining(markdownPolicySources, 'isSafeExternalMarkdownLink')).toEqual([]);
    for (const file of markdownPolicySources) {
      const value = source(file);
      if (
        file.startsWith('apps/workshop/')
        && value.includes('isSafeWorkshopMarkdownExternalLink')
      ) {
        expect(value).toContain(
          "from '@daoyuan/catalog/embed/protocol/workshop-dymod/markdown-link-policy'",
        );
      }
    }
  });
});
