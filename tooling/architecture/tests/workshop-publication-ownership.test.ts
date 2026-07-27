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

function filesMatching(files: readonly string[], pattern: RegExp): string[] {
  return files.filter((file) => pattern.test(source(file))).sort();
}

describe('Workshop publication ownership', () => {
  const workshopSources = productionSources(['apps/workshop/src']);
  const publicationSources = productionSources([
    'apps/workshop/src/modules/publication',
  ]);
  const identitySources = productionSources([
    'apps/workshop/src/modules/identity',
  ]);
  const publicationRouteSources = productionSources([
    'apps/workshop/src/app/workshop/api/review/publications',
  ]);

  it('keeps publication identity, status, persisted input, and HTTP schemas in publication', () => {
    const concreteOwners = [
      {
        pattern: /\bconst releasePublicationIdSchema\s*=/u,
        file: 'apps/workshop/src/modules/publication/domain/release-publication.ts',
      },
      {
        pattern: /\bconst releasePublicationStatusSchema\s*=/u,
        file: 'apps/workshop/src/modules/publication/domain/release-publication.ts',
      },
      {
        pattern: /\bconst releasePublicationInputEnvelopeSchemaV1\s*=/u,
        file:
          'apps/workshop/src/modules/publication/domain/release-publication-input.ts',
      },
      {
        pattern: /\bconst releasePublicationInputCodec\s*=/u,
        file:
          'apps/workshop/src/modules/publication/domain/release-publication-input.ts',
      },
      {
        pattern: /\bconst workshopPublicationStatusDataSchemaV1\s*=/u,
        file: 'apps/workshop/src/modules/publication/domain/browser-transport.ts',
      },
    ] as const;

    for (const { pattern, file } of concreteOwners) {
      expect(filesMatching(workshopSources, pattern), pattern.source).toEqual([
        file,
      ]);
    }
  });

  it('keeps review compatibility entries implementation-free and one-way', () => {
    const compatibilityFiles = [
      'apps/workshop/src/modules/review/ui/contracts.ts',
      'apps/workshop/src/modules/review/ui/publication-http.ts',
      'apps/workshop/src/app/workshop/api/review/publications/_lib/contracts.ts',
      'apps/workshop/src/app/workshop/api/review/publications/_lib/request-service.ts',
    ] as const;

    for (const file of compatibilityFiles) {
      const value = source(file);
      expect(value, file).not.toMatch(
        /\bz\.(?:object|strictObject|discriminatedUnion|enum|union)\b/u,
      );
      expect(value, file).not.toContain('createEnvelopeSchema');
      expect(value, file).not.toContain('createVersionedEnvelopeCodec');
      expect(value, file).not.toMatch(/\b(?:async\s+)?function\b/u);
    }
    for (const file of compatibilityFiles.slice(0, 3)) {
      expect(source(file), file).toContain(
        '@/modules/publication/domain/browser-transport',
      );
    }
    expect(source(compatibilityFiles[3])).toContain(
      '@/modules/review/server/publication-request-service',
    );

    for (const file of publicationSources) {
      expect(source(file), file).not.toContain('@/modules/review');
    }
  });

  it('keeps publication-review orchestration out of App Router adapters', () => {
    const orchestrationTokens = [
      'withMutationActor',
      'readPublicationStatus',
      'registerManualRetry',
      'dispatchRegisteredAttempt',
      'projectPublicationStatus',
      'requireWorkshopCapability',
    ] as const;

    for (const file of publicationRouteSources) {
      const value = source(file);
      for (const token of orchestrationTokens) {
        expect(value, `${file}: ${token}`).not.toContain(token);
      }
    }

    expect(filesMatching(
      workshopSources,
      /\bfunction createWorkshopPublicationRequestService\b/u,
    )).toEqual([
      'apps/workshop/src/modules/review/server/publication-request-service.ts',
    ]);
  });

  it('composes the Registry projection through the Identity port without a locator', () => {
    for (const file of identitySources) {
      expect(source(file), file).not.toContain('@/modules/registry');
    }

    const compositionFile =
      'apps/workshop/src/app/workshop/_lib/request-identity-runtime.ts';
    const value = source(compositionFile);
    expect(value).toContain('createWorkshopIdentityRuntime');
    expect(value).toContain(
      'createWorkshopRegistryAvailabilityGovernanceProducer',
    );
    expect(value).toContain(
      'export function createWorkshopRegistryBackedRequestIdentity',
    );
    expect(value).not.toMatch(/\b(?:let|var)\s+/u);
    expect(value).not.toMatch(
      /\b(?:prepareCurrentPublisherProfile|withWorkshopDb|retry|transaction)\b/u,
    );
  });
});
