import {
  createBlankAuthoringDraft,
  createDraftEntry,
  WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES,
  WORKSHOP_AUTHORING_README_SOURCE_MAX_BYTES,
  WORKSHOP_AUTHORING_STYLE_SOURCE_MAX_BYTES,
} from '@/modules/authoring/domain';
import {
  type DraftUpdateProfilePhase,
} from '@/modules/authoring/server/drizzle-draft-write';
import { createWorkshopPackageDraft } from '@/modules/authoring/server/package-create';
import {
  createWorkshopDraftEntry,
  createWorkshopDraftStyle,
  updateWorkshopDraftEntry,
  updateWorkshopDraftReadme,
} from '@/modules/authoring/server/section-mutations';
import type { DraftEntryV1 } from '@/modules/content/domain';
import {
  createDrizzleProfilePersistence,
  createWorkshopIdentityService,
  createWorkshopRequestIdentity,
  commitWorkshopProfileMutation,
  WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES,
} from '@/modules/identity/server';
import { readAuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { createDiscordSessionToken } from '@daoyuan/auth/session/server';
import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
import { createWorkshopPGliteTestDatabase } from '../database/local-pglite';

const profileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789abd';
const workItemId = '01890d57-02d8-7cc1-98a1-123456789abe';
const draftId = '01890d57-02d8-7cc1-98a1-123456789abf';
const entryRecordId = '01890d57-02d8-7cc1-98a1-123456789ac0';
const entryId = `entry_${entryRecordId}`;
const styleCount = 15;
const warmupCount = 2;
const sampleCount = 8;
const styleBytes = WORKSHOP_AUTHORING_STYLE_SOURCE_MAX_BYTES - 24_288;
const readmeBytes = Math.min(WORKSHOP_AUTHORING_README_SOURCE_MAX_BYTES, 64_000);
const entryBytes = Math.min(WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES - 2_048, 300_000);

type Operation = 'readme' | 'entry';
type ProfilePhase = DraftUpdateProfilePhase | 'request-total';

function environment(): Readonly<Record<string, string>> {
  return {
    VERCEL_ENV: 'development',
    DAOYUAN_AUTH_SESSION_SECRET: Buffer.alloc(32, 4).toString('base64'),
    [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring]: JSON.stringify({
      schemaVersion: 1,
      data: {
        active: { keyVersion: 2, key: Buffer.alloc(32, 1).toString('base64') },
        retained: [{ keyVersion: 1, key: Buffer.alloc(32, 2).toString('base64') }],
      },
    }),
    [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.publisherKey]: JSON.stringify({
      schemaVersion: 1,
      data: { keyVersion: 3, key: Buffer.alloc(32, 3).toString('base64') },
    }),
  };
}

async function createRequest(): Promise<Request> {
  const environmentValues = environment();
  const { token } = await createDiscordSessionToken({
    id: '123456789012345678',
    username: 'profile',
    displayName: 'Autosave Profile',
    avatarHash: null,
  }, readAuthSessionRuntimeConfig(environmentValues), DAOYUAN_WIKI_LEGAL_VERSION);
  return new Request('https://daoyuan.example/workshop/api/authoring', {
    headers: { Cookie: `daoyuan-session-development=${token}` },
  });
}

function percentile(samples: readonly number[], ratio: number): number {
  const sorted = [...samples].sort((left, right) => left - right);
  const index = Math.max(0, Math.ceil(sorted.length * ratio) - 1);
  return sorted[index] ?? 0;
}

function summarize(samples: readonly number[]) {
  return Object.freeze({
    samples: samples.length,
    p50Ms: Number(percentile(samples, 0.5).toFixed(2)),
    p95Ms: Number(percentile(samples, 0.95).toFixed(2)),
  });
}

function withEntryContent(entry: DraftEntryV1, content: string): DraftEntryV1 {
  if (entry.type === 'regex') throw new Error('Profile entry must be a worldbook entry');
  return {
    ...entry,
    content: {
      ...entry.content,
      worldbook: { ...entry.content.worldbook, content },
    },
  };
}

async function main(): Promise<void> {
  const database = await createWorkshopPGliteTestDatabase();
  const samples = new Map<Operation, Map<ProfilePhase, number[]>>();
  let activeOperation: Operation | null = null;
  const record = (operation: Operation, phase: ProfilePhase, durationMs: number) => {
    let byPhase = samples.get(operation);
    if (!byPhase) {
      byPhase = new Map();
      samples.set(operation, byPhase);
    }
    const durations = byPhase.get(phase) ?? [];
    durations.push(durationMs);
    byPhase.set(phase, durations);
  };

  try {
    const profileIds = [profileId][Symbol.iterator]();
    const authoringIds = [
      packageRecordId,
      workItemId,
      draftId,
      entryRecordId,
    ][Symbol.iterator]();
    const identity = createWorkshopIdentityService(
      createDrizzleProfilePersistence(database.execute),
      () => profileIds.next().value ?? profileId,
      () => new Date('2026-08-25T08:00:00.000Z'),
    );
    const profileDraftUpdate = (phase: DraftUpdateProfilePhase, durationMs: number) => {
        if (activeOperation !== null) record(activeOperation, phase, durationMs);
    };
    const requestIdentity = createWorkshopRequestIdentity(identity);
    const generateAuthoringId = () => authoringIds.next().value ?? entryRecordId;
    const sectionMutationOptions = Object.freeze({
      generateEntryId: generateAuthoringId,
      profile: profileDraftUpdate,
    });
    const request = await createRequest();
    const environmentValues = environment();
    await requestIdentity.withMutationActor(
      request,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await createWorkshopPackageDraft(actor, transaction, 'mod', {
          schemaVersion: 1,
          data: {
            clientRequestId: '019b1022-8a8e-7a86-96e8-3d458ac39600',
            displayName: 'Autosave Profile',
            slug: 'autosave_profile',
          },
        }, generateAuthoringId),
      ),
      environmentValues,
    );

    let revision = 0;
    for (let index = 0; index < styleCount; index += 1) {
      const saved = (await requestIdentity.withMutationActor(
        request,
        async (actor, transaction) => commitWorkshopProfileMutation(
          await createWorkshopDraftStyle(actor, transaction, {
            schemaVersion: 1,
            data: {
              draftId,
              expectedRevision: revision,
              path: `assets/profile-${String(index).padStart(2, '0')}.css`,
              content: 's'.repeat(styleBytes),
            },
          }, sectionMutationOptions),
        ),
        environmentValues,
      )).result;
      revision = saved.revision;
    }
    const created = (await requestIdentity.withMutationActor(
      request,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await createWorkshopDraftEntry(actor, transaction, {
          schemaVersion: 1,
          data: {
            draftId,
            expectedRevision: revision,
            type: 'worldbook',
            label: 'Profile entry',
          },
        }, sectionMutationOptions),
      ),
      environmentValues,
    )).result;
    revision = created.revision;
    const blankEntry = createDraftEntry(
      createBlankAuthoringDraft('Autosave Profile'),
      { type: 'worldbook', label: 'Profile entry' },
      {
        entryId: () => entryId,
        regexId: () => '00000000-0000-4000-8000-000000000001',
      },
    ).draft.entries[entryId];
    if (!blankEntry) throw new Error('Profile entry fixture was not created');
    let currentEntry = withEntryContent(blankEntry, 'e'.repeat(entryBytes));
    let saved = (await requestIdentity.withMutationActor(
      request,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await updateWorkshopDraftEntry(actor, transaction, {
          schemaVersion: 1,
          data: { draftId, expectedRevision: revision, entryId, entry: currentEntry },
        }, sectionMutationOptions),
      ),
      environmentValues,
    )).result;
    revision = saved.revision;
    saved = (await requestIdentity.withMutationActor(
      request,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await updateWorkshopDraftReadme(actor, transaction, {
          schemaVersion: 1,
          data: { draftId, expectedRevision: revision, readme: 'r'.repeat(readmeBytes) },
        }, sectionMutationOptions),
      ),
      environmentValues,
    )).result;
    revision = saved.revision;

    const fixturePayloadBytes = saved.payloadBytes;
    const executeMutation = async (operation: Operation, variant: number) => {
      activeOperation = operation;
      const startedAt = performance.now();
      try {
        if (operation === 'readme') {
          const result = (await requestIdentity.withMutationActor(
            request,
            async (actor, transaction) => commitWorkshopProfileMutation(
              await updateWorkshopDraftReadme(actor, transaction, {
                schemaVersion: 1,
                data: {
                  draftId,
                  expectedRevision: revision,
                  readme: (variant % 2 === 0 ? 'r' : 'q').repeat(readmeBytes),
                },
              }, sectionMutationOptions),
            ),
            environmentValues,
          )).result;
          revision = result.revision;
          return;
        }
        currentEntry = withEntryContent(
          currentEntry,
          (variant % 2 === 0 ? 'e' : 'f').repeat(entryBytes),
        );
        const result = (await requestIdentity.withMutationActor(
          request,
          async (actor, transaction) => commitWorkshopProfileMutation(
            await updateWorkshopDraftEntry(actor, transaction, {
              schemaVersion: 1,
              data: { draftId, expectedRevision: revision, entryId, entry: currentEntry },
            }, sectionMutationOptions),
          ),
          environmentValues,
        )).result;
        revision = result.revision;
      } finally {
        record(operation, 'request-total', performance.now() - startedAt);
        activeOperation = null;
      }
    };

    for (let index = 0; index < warmupCount; index += 1) {
      await executeMutation('readme', index + 1);
      await executeMutation('entry', index + 1);
    }
    samples.clear();
    for (let index = 0; index < sampleCount; index += 1) {
      await executeMutation('readme', index + warmupCount + 1);
      await executeMutation('entry', index + warmupCount + 1);
    }

    const phases: readonly ProfilePhase[] = [
      'materialize',
      'proposal-schema',
      'canonical-hash',
      'slice-planning',
      'lock-held',
      'request-total',
    ];
    const operations = Object.fromEntries((['readme', 'entry'] as const).map((operation) => [
      operation,
      Object.fromEntries(phases.map((phase) => [
        phase,
        summarize(samples.get(operation)?.get(phase) ?? []),
      ])),
    ]));
    process.stdout.write(`${JSON.stringify({
      scenario: 'near-quota-authoring-autosave',
      database: 'PGlite with current Workshop migrations',
      warmupCount,
      sampleCount,
      draftPayloadBytes: fixturePayloadBytes,
      sections: { styles: styleCount, styleBytes, readmeBytes, entryBytes },
      operations,
    }, null, 2)}\n`);
  } finally {
    await database.close();
  }
}

await main();
