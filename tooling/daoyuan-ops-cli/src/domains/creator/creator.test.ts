import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import { verifyWorkshopDymodRelease } from '@daoyuan/rules/transport/verifier';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestCapabilityContext } from '../../kernel/testing/capability-context';
import draftGet from './draft/get';
import draftSubmit from '../workshop/draft/submit';
import draftUpdate from './draft/update';
import draftValidate from '../workshop/draft/validate';
import publicationVerify from './publication/verify';
import publicationWait from '../workshop/publication/wait';
import release from './release';
import submissionApprove from './submission/approve';
import { runPromise } from '@daoyuan/effect-kit/run';

// The snapshot codecs and signature primitive have their own owner tests; here
// they decode the fake Registry's plain JSON so the CLI flow stays observable.
vi.mock('@daoyuan/domain/registry/snapshot', async (importOriginal) => {
  const decode = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes)) as never;
  return {
    ...await importOriginal<typeof import('@daoyuan/domain/registry/snapshot')>(),
    decodeRegistrySnapshotDescriptorCanonicalBytesV1: async (bytes: Uint8Array) => ({ wire: decode(bytes) }),
    verifyRegistrySnapshotDescriptorSignaturePrimitiveV1: async (descriptor: unknown) => descriptor,
    assertRegistrySnapshotDescriptorFreshAtV1: (descriptor: unknown) => descriptor,
    verifyRegistryIndexBytesAgainstDescriptorV1: async (_descriptor: unknown, bytes: Uint8Array) => ({ current: decode(bytes) }),
    decodeRegistryAvailablePackage: (value: unknown) => value,
    verifyReleaseDocumentBytesAgainstIndexReleaseV1: async () => ({}),
  };
});
// The real verifier stays the default; a passing signed archive is its own owner's test.
vi.mock('@daoyuan/rules/transport/verifier', async (importOriginal) => {
  const real = await importOriginal<typeof import('@daoyuan/rules/transport/verifier')>();
  return { ...real, verifyWorkshopDymodRelease: vi.fn(real.verifyWorkshopDymodRelease) };
});

const contentBase = 'https://content.example/';
const publisherId = `pub_v1_${'b'.repeat(32)}`;
const packageId = `mod:${publisherId}.creator`;
const ids = {
  draft: '01890d57-02d8-7cc1-98a1-000000000001',
  packageRecord: '01890d57-02d8-7cc1-98a1-000000000002',
  run: '01890d57-02d8-7cc1-98a1-000000000003',
  submission: '01890d57-02d8-7cc1-98a1-000000000004',
  publication: '01890d57-02d8-7cc1-98a1-000000000005',
  release: '01890d57-02d8-7cc1-98a1-000000000006',
  upload: '01890d57-02d8-7cc1-98a1-000000000009',
};
const entryId = 'entry_01890d57-02d8-7cc1-98a1-000000000007';
const at = '2026-11-01T00:00:00.000Z';
const mutationToken = `review_cas_v1_${'A'.repeat(43)}`;
const token = 'operator-token-value-0123456789abcdef';
const environment = { DAOYUAN_WORKSHOP_OPERATOR_TOKEN: token, HOME: '/nonexistent' };
const regex = {
  id: '123e4567-e89b-42d3-a456-426614174000',
  scriptName: 'Creator',
  disabled: false,
  runOnEdit: true,
  findRegex: '\\[creator\\]',
  trimStrings: [],
  replaceString: 'new build',
  placement: [2],
  substituteRegex: 0,
  minDepth: null,
  maxDepth: null,
  markdownOnly: true,
  promptOnly: false,
};
const artifactBytes = new TextEncoder().encode('signed dymod bytes');
const releaseDocumentBytes = new TextEncoder().encode('{"release":"document"}');
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const artifactIdentity = { sha256: sha256(artifactBytes), byteLength: artifactBytes.byteLength, mediaType: DYMOD_ARTIFACT_MEDIA_TYPE };

type Stage = 'draft' | 'awaiting_review' | 'rejected' | 'approved' | 'published';

/** A fake Workshop and Registry for one Creator package, recording every request. */
function workshop() {
  const state = {
    stage: 'draft' as Stage,
    revision: 3,
    content: { ...regex, replaceString: 'old build' } as Record<string, unknown>,
    uploaded: null as Record<string, unknown> | null,
    /** Content the server stores instead of the submitted one, to model a lossy save. */
    corruptSave: null as Record<string, unknown> | null,
    gate: 'passed' as 'passed' | 'blocked',
    decided: false,
    publication: 'succeeded' as 'running' | 'succeeded' | 'failed',
    listed: true,
    downloadBytes: artifactBytes,
    overrides: new Map<string, () => Response>(),
  };
  const requests: { method: string; url: string; authorization: string | null; body: unknown }[] = [];
  const run = (status: 'queued' | 'completed', purpose: 'draft_gate' | 'submission_evidence' = 'draft_gate') => ({
    purpose,
    validationRunId: ids.run,
    revision: state.revision,
    rulesetVersion: 'workshop-v1',
    matchesDraftRevision: true,
    staleReasons: [],
    isStale: false,
    status,
    ...(status === 'completed'
      ? { summary: { errorCount: state.gate === 'passed' ? 0 : 1, warningCount: 0, infoCount: 0, gate: state.gate }, canSubmit: purpose === 'draft_gate' && state.gate === 'passed' }
      : { canSubmit: false }),
  });
  const editor = () => ({
    schemaVersion: 1,
    data: {
      package: { packageRecordId: ids.packageRecord, packageId, packageType: 'mod', slug: 'creator', removedAt: null },
      stage: state.stage,
      draft: { draftId: ids.draft, revision: state.revision, displayName: 'Creator', frozen: state.stage !== 'draft', updatedAt: at },
      contentSummary: { dependencyCount: 0, conflictCount: 0, entryCount: 1, assetCount: 0, styleCount: 0, hasReadme: false },
      baseRelease: null,
      latestRelease: null,
      validation: null,
      submission: state.stage === 'draft' ? null : { submissionId: ids.submission, version: '1.0.0', submittedAt: at },
      rejection: null,
      publication: state.stage === 'approved' || state.stage === 'published'
        ? { releasePublicationId: ids.publication, version: '1.0.0', status: state.stage === 'published' ? 'succeeded' : 'running', failure: null, createdAt: at, updatedAt: at }
        : null,
      permissions: {
        canEdit: state.stage === 'draft', canValidate: true, canSubmit: true, canDeletePackage: false,
        canCreateRejectedRevision: false, canCreateNextVersion: false, canViewPrivateAssets: true,
      },
    },
  });
  const decision = { reviewer: { role: 'admin', label: '管理员' }, decidedAt: at, outcome: 'approved', note: null, releasePublication: { releasePublicationId: ids.publication, status: 'pending' } };
  const submission = () => ({
    schemaVersion: 1,
    data: {
      submission: { submissionId: ids.submission, packageId, version: '1.0.0', packageType: 'mod', displayName: 'Creator', owner: { kind: 'community', publisherId }, submittedAt: at },
      mutationToken,
      contentSummary: { dependencyCount: 1, conflictCount: 0, entryCount: 1, styleCount: 0, assetCount: 0, hasReadme: false },
      locatorOptions: { entries: [], assets: [], styles: [], relations: { dependency: [], conflict: [] }, truncated: false },
      validation: { rulesetVersion: 'workshop-v1', summary: { errorCount: 0, warningCount: 0, infoCount: 0, gate: 'passed' }, findingCount: 0, evidence: { isStale: false, staleReasons: [] } },
      decision: state.decided ? decision : null,
      diff: {
        isInitialRelease: true,
        baselinePackage: null,
        currentPackage: { type: 'mod', id: packageId, name: `${publisherId}.creator`, version: '1.0.0', displayName: 'Creator', publisherId },
        summary: { packageFieldChanges: 0, relationChanges: 0, entryChanges: 0, assetChanges: 0, textFileChanges: 0 },
      },
      resolution: { resolverVersion: 1, resolvable: true, compatibleCoreVersions: ['1.0.0'], attemptCount: 1, failedAttemptCount: 0 },
    },
  });
  const publication = () => ({
    schemaVersion: 1,
    data: {
      releasePublicationId: ids.publication,
      packageId,
      version: '1.0.0',
      attemptCount: 1,
      attempts: [{
        attemptId: ids.run,
        reason: 'initial',
        createdAt: at,
        status: state.publication,
        startedAt: at,
        finishedAt: state.publication === 'running' ? null : at,
        failure: state.publication === 'failed'
          ? { code: 'ARTIFACT_UPLOAD_FAILED', classification: 'object_write', retryable: false, safeMessage: 'Upload failed' }
          : null,
      }],
      createdAt: at,
      updatedAt: at,
      status: state.publication,
      canRetry: false,
      releaseId: state.publication === 'succeeded' ? ids.release : null,
    },
  });
  const entry = () => ({
    schemaVersion: 1,
    data: { draftId: ids.draft, revision: state.revision, entryId, contentVersion: 2, entry: { type: 'regex', content: state.content } },
  });
  const descriptor = { trustDomain: 'preview', generation: '7', signature: { keyId: 'registry-v1', value: 'x' }, indexPath: 'indexes/current.json', contentBaseUrl: contentBase };
  const index = () => ({
    packages: [{
      packageId,
      releases: state.listed
        ? [{
            version: '1.0.0',
            availability: 'available',
            artifact: artifactIdentity,
            releaseDocument: { pathname: 'packages/creator/release-document.json', sha256: sha256(releaseDocumentBytes), byteLength: releaseDocumentBytes.byteLength },
          }]
        : [],
    }],
  });
  const keys = {
    schemaVersion: 1,
    data: {
      trustDomain: 'preview',
      keys: { 'registry-v1': { algorithm: 'Ed25519', format: 'raw', encoding: 'base64url', value: '11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo' } },
    },
  };
  const artifactPath = `/workshop/api/registry/packages/${encodeURIComponent(packageId)}/releases/1.0.0/artifact`;

  const fetch = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? 'GET';
    const body = typeof init.body === 'string' ? JSON.parse(init.body) as unknown : undefined;
    const authorization = new Headers(init.headers).get('authorization');
    requests.push({ method, url: url.href, authorization, body });
    const route = `${method} ${url.pathname}${url.search}`;
    const override = state.overrides.get(route);
    if (override) return override();
    const draft = `/workshop/api/drafts/${ids.draft}`;
    switch (route) {
      case `GET ${draft}/editor`:
        return Response.json(editor());
      case `GET ${draft}/entries`:
        return Response.json({ schemaVersion: 2, data: { draftId: ids.draft, revision: state.revision, contentVersion: 2, entries: [
          { entryId, type: 'regex', label: 'Creator', order: 0, localId: regex.id },
          { entryId: 'entry_01890d57-02d8-7cc1-98a1-000000000008', type: 'worldbook', label: 'Lore', order: 1, localId: 7 },
        ] } });
      case `GET ${draft}/entries/${entryId}/source`:
        return Response.json(entry());
      case 'POST /workshop/api/assets/entry-content/upload-intents':
        return Response.json({ schemaVersion: 1, data: {
          uploadIntentId: ids.upload, status: 'reserved', uploadDeadlineAt: at,
          maximumSizeInBytes: 1_000_000, mediaType: 'application/json',
        } }, { status: 201 });
      case `PUT /workshop/api/assets/entry-content/upload-intents/${ids.upload}/content`:
        state.uploaded = body as Record<string, unknown>;
        return Response.json({ schemaVersion: 1, data: {
          uploadIntentId: ids.upload, status: 'ready', resourceKind: 'regex',
          blobId: `sha256:${'a'.repeat(64)}`, byteLength: 100, reused: false,
          seed: { name: regex.scriptName, enabled: true, localId: regex.id },
        } });
      case `POST /workshop/api/assets/entry-content/upload-intents/${ids.upload}/attach`: {
        const data = (body as { data: { expectedRevision: number } }).data;
        if (data.expectedRevision !== state.revision) {
          return Response.json({ schemaVersion: 1, data: { code: 'DRAFT_REVISION_CONFLICT', message: 'The Workshop draft revision is stale' } }, { status: 409 });
        }
        state.content = state.corruptSave ?? state.uploaded!;
        state.revision += 1;
        return Response.json({ schemaVersion: 1, data: { draftId: ids.draft, revision: state.revision, status: 'attached' } });
      }
      case `POST /workshop/api/assets/upload-intents/${ids.upload}/cancel`:
        state.uploaded = null;
        return Response.json({ schemaVersion: 1, data: {} });
      case `POST ${draft}/validation-runs`:
        return Response.json({ schemaVersion: 1, data: run('queued') }, { status: 202 });
      case `GET /workshop/api/validation-runs/${ids.run}`:
        return Response.json({ schemaVersion: 1, data: run('completed') });
      case `POST ${draft}/submissions`:
        if (state.gate !== 'passed') {
          return Response.json({ schemaVersion: 1, data: { outcome: 'validation_blocked', validation: run('completed') } }, { status: 422 });
        }
        state.stage = 'awaiting_review';
        return Response.json({
          schemaVersion: 1,
          data: {
            outcome: 'submitted',
            submission: { submissionId: ids.submission, version: '1.0.0', workItemStatus: 'awaiting_review', submittedAt: at, changed: true },
            validation: run('completed', 'submission_evidence'),
          },
        }, { status: 201 });
      case `GET /workshop/api/review/submissions/${ids.submission}`:
        return Response.json(submission());
      case `GET /workshop/api/review/submissions/${ids.submission}/section?section=validation`:
        return Response.json({ schemaVersion: 1, data: { kind: 'validation', items: [], total: 0, nextOffset: null } });
      case `POST /workshop/api/review/submissions/${ids.submission}/decisions`:
        state.decided = true;
        state.stage = 'approved';
        return Response.json({ schemaVersion: 2, data: { ...decision, reviewer: { role: 'admin' } } }, { status: 201 });
      case `GET /workshop/api/review/publications/${ids.publication}`:
        return Response.json(publication());
      case 'GET /workshop/api/registry/dymod-keys':
        return Response.json(keys);
      case 'GET /workshop-static/registry/v1/current.json':
        return Response.json(descriptor);
      case `HEAD ${artifactPath}`:
        return new Response(null, { headers: { 'X-Daoyuan-Artifact-SHA256': artifactIdentity.sha256, 'X-Daoyuan-Artifact-Byte-Length': String(artifactIdentity.byteLength) } });
      case `GET ${artifactPath}`:
        return Response.json({
          schemaVersion: 1,
          data: { packageId, version: '1.0.0', artifact: artifactIdentity, signingKeyId: 'dymod-v1', download: { url: 'https://blob.example/creator.dymod', validUntil: at } },
        });
      case 'GET /indexes/current.json':
        return Response.json(index());
      case 'GET /packages/creator/release-document.json':
        return new Response(releaseDocumentBytes);
      case 'GET /creator.dymod':
        return new Response(state.downloadBytes);
      default:
        return Response.json({ schemaVersion: 1, data: { code: 'NOT_FOUND', message: `No route ${route}` } }, { status: 404 });
    }
  });
  vi.stubGlobal('fetch', fetch);
  const writes = () => requests.filter(({ method }) => method !== 'GET' && method !== 'HEAD');
  return { state, requests, writes };
}

let repositoryRoot: string;
const artifact = 'out/character-creator.regex.json';

beforeEach(async () => {
  repositoryRoot = await mkdtemp(join(tmpdir(), 'creator-ops-'));
  await mkdir(join(repositoryRoot, 'out'));
  await writeFile(join(repositoryRoot, artifact), `${JSON.stringify(regex, null, 2)}\n`);
});
afterEach(() => vi.unstubAllGlobals());

const run = () => createTestCapabilityContext({}, { repositoryRoot, environment });
const target = 'preview' as const;
const verified = (content: unknown) => vi.mocked(verifyWorkshopDymodRelease).mockResolvedValueOnce({
  release: { packageId, version: '1.0.0', artifact: artifactIdentity, releaseDocumentSha256: sha256(releaseDocumentBytes) },
  package: { type: 'mod', id: packageId, name: `${publisherId}.creator`, version: '1.0.0', displayName: 'Creator', publisherId },
  entries: [{ entryId, kind: 'regex', defaultEnabled: true, content }],
} as never);

describe('creator draft', () => {
  it('reads the draft and entry with the operator token', async () => {
    const fake = workshop();
    const { context } = await run();
    const result = await runPromise(draftGet.run({ target, draft: ids.draft, entryId }, context));

    expect(result).toMatchObject({
      status: 'passed',
      data: {
        draftId: ids.draft, revision: 3, stage: 'draft', package: { packageId },
        // Maps the artifact's Regex `id` to the platform entry id `--entry-id` takes.
        regexEntries: [{ entryId, localId: regex.id, label: 'Creator' }],
        entry: { entryId, type: 'regex', revision: 3 },
      },
    });
    expect(fake.requests.every(({ authorization }) => authorization === `Bearer ${token}`)).toBe(true);
  });

  it.each([
    [401, 'blocked', /rejected the operator token/u],
    [403, 'blocked', /not an active administrator/u],
  ])('reports %i as %s', async (status, outcome, reason) => {
    const fake = workshop();
    fake.state.overrides.set(`GET /workshop/api/drafts/${ids.draft}/editor`, () => Response.json(
      { schemaVersion: 1, data: { code: status === 401 ? 'UNAUTHORIZED' : 'OPERATOR_PROFILE_FORBIDDEN', message: 'No' } },
      { status },
    ));
    const { context, steps } = await run();
    await expect(runPromise(draftGet.run({ target, draft: ids.draft }, context))).rejects.toMatchObject({ status: outcome, message: expect.stringMatching(reason) });
    expect(steps.at(-1)).toMatchObject({ name: 'read-draft', status: outcome });
  });

  it('plans an update without writing', async () => {
    const fake = workshop();
    const { context, steps } = await run();
    const result = await runPromise(draftUpdate.run({ target, draft: ids.draft, entryId, artifact, apply: false }, context));

    expect(result).toMatchObject({ status: 'passed', data: { applied: false, matches: false, revision: 3 } });
    expect(steps.at(-1)).toMatchObject({ name: 'save-entry', status: 'skipped' });
    expect(fake.writes()).toEqual([]);
  });

  it('saves the artifact at the read revision and reads the exact content back', async () => {
    const fake = workshop();
    const { context } = await run();
    const result = await runPromise(draftUpdate.run({ target, draft: ids.draft, entryId, artifact, apply: true }, context));

    expect(result).toMatchObject({ status: 'passed', data: { applied: true, previousRevision: 3, revision: 4, matches: true } });
    expect(fake.writes()).toEqual([
      expect.objectContaining({ method: 'POST', body: { schemaVersion: 1, data: {
        draftId: ids.draft, clientRequestId: expect.stringMatching(/^[0-9a-f-]{14}7[0-9a-f-]+$/u),
        resourceKind: 'regex', declaredByteLength: Buffer.byteLength(JSON.stringify(regex)),
      } } }),
      expect.objectContaining({ method: 'PUT', body: regex }),
      expect.objectContaining({ method: 'POST', body: { schemaVersion: 1, data: {
        draftId: ids.draft, expectedRevision: 3, operation: { kind: 'replace', entryId },
      } } }),
    ]);
    expect(fake.state.content).toEqual(regex);
  });

  it('skips the write when the saved entry already equals the artifact', async () => {
    const fake = workshop();
    fake.state.content = { ...regex };
    const { context } = await run();
    await expect(runPromise(draftUpdate.run({ target, draft: ids.draft, entryId, artifact, apply: true }, context)))
      .resolves.toMatchObject({ data: { applied: false, matches: true } });
    expect(fake.writes()).toEqual([]);
  });

  it('fails when the saved content differs from the artifact', async () => {
    const fake = workshop();
    fake.state.corruptSave = { ...regex, replaceString: 'truncated' };
    const { context, steps } = await run();
    await expect(runPromise(draftUpdate.run({ target, draft: ids.draft, entryId, artifact, apply: true }, context)))
      .rejects.toMatchObject({ status: 'failed', message: expect.stringContaining('differs from out/character-creator.regex.json') });
    expect(steps.at(-1)).toMatchObject({ name: 'save-entry', status: 'failed' });
  });

  it('fails a revision conflict with the server code', async () => {
    const fake = workshop();
    fake.state.overrides.set(`POST /workshop/api/assets/entry-content/upload-intents/${ids.upload}/attach`, () => Response.json(
      { schemaVersion: 1, data: { code: 'DRAFT_REVISION_CONFLICT', message: 'The Workshop draft revision is stale' } },
      { status: 409 },
    ));
    const { context } = await run();
    await expect(runPromise(draftUpdate.run({ target, draft: ids.draft, entryId, artifact, apply: true }, context))).rejects.toMatchObject({
      status: 'failed',
      message: expect.stringContaining('DRAFT_REVISION_CONFLICT: The Workshop draft revision is stale'),
    });
    expect(fake.writes().at(-1)?.url).toContain(`/upload-intents/${ids.upload}/cancel`);
  });

  it('cancels a failed upload without replacing the entry', async () => {
    const fake = workshop();
    fake.state.overrides.set(`PUT /workshop/api/assets/entry-content/upload-intents/${ids.upload}/content`, () => Response.json(
      { schemaVersion: 1, data: { code: 'PRIVATE_RESOURCE_BUSY', message: 'Resource is busy' } }, { status: 409 },
    ));
    const { context } = await run();
    await expect(runPromise(draftUpdate.run({ target, draft: ids.draft, entryId, artifact, apply: true }, context)))
      .rejects.toMatchObject({ message: expect.stringContaining('PRIVATE_RESOURCE_BUSY') });
    expect(fake.state.revision).toBe(3);
    expect(fake.state.content.replaceString).toBe('old build');
    expect(fake.writes().at(-1)?.url).toContain(`/upload-intents/${ids.upload}/cancel`);
  });

  it('validates only with --apply and waits for the run', async () => {
    const fake = workshop();
    const plan = await run();
    await expect(runPromise(draftValidate.run({ target, draft: ids.draft, apply: false }, plan.context))).resolves.toMatchObject({ data: { applied: false } });
    expect(fake.writes()).toEqual([]);

    const apply = await run();
    await expect(runPromise(draftValidate.run({ target, draft: ids.draft, apply: true }, apply.context))).resolves.toMatchObject({
      data: { applied: true, validation: { runId: ids.run, status: 'completed', summary: { gate: 'passed' } } },
    });
    expect(fake.writes()).toEqual([expect.objectContaining({ method: 'POST', body: { schemaVersion: 1, data: { expectedRevision: 3 } } })]);
  });

  it('fails a blocked validation gate', async () => {
    workshop().state.gate = 'blocked';
    const { context } = await run();
    await expect(runPromise(draftValidate.run({ target, draft: ids.draft, apply: true }, context))).rejects.toMatchObject({
      status: 'failed',
      message: expect.stringContaining('blocks submission with 1 errors'),
    });
  });

  it('submits the expected revision only with --apply', async () => {
    const fake = workshop();
    const stale = await run();
    await expect(runPromise(draftSubmit.run({ target, draft: ids.draft, expectedRevision: '2', apply: true }, stale.context)))
      .rejects.toMatchObject({ status: 'failed', message: expect.stringContaining('is at revision 3, not 2') });
    const plan = await run();
    await expect(runPromise(draftSubmit.run({ target, draft: ids.draft, expectedRevision: '3', apply: false }, plan.context)))
      .resolves.toMatchObject({ data: { applied: false } });
    expect(fake.writes()).toEqual([]);

    const apply = await run();
    await expect(runPromise(draftSubmit.run({ target, draft: ids.draft, expectedRevision: '3', apply: true }, apply.context)))
      .resolves.toMatchObject({ data: { applied: true, submissionId: ids.submission, version: '1.0.0' } });
  });
});

describe('creator submission and publication', () => {
  it('approves with the mutation and reviewed analysis tokens only with --apply, and not twice', async () => {
    const fake = workshop();
    fake.state.stage = 'awaiting_review';
    const analysisViewToken = `script_review_view_v1_${'c'.repeat(43)}`;
    const plan = await run();
    await expect(runPromise(submissionApprove.run({ target, submissionId: ids.submission, analysisViewToken, apply: false }, plan.context)))
      .resolves.toMatchObject({ data: { applied: false, releasePublicationId: null } });
    expect(fake.writes()).toEqual([]);

    const apply = await run();
    await expect(runPromise(submissionApprove.run({ target, submissionId: ids.submission, analysisViewToken, note: 'Ship it', apply: true }, apply.context)))
      .resolves.toMatchObject({ data: { applied: true, releasePublicationId: ids.publication } });
    expect(fake.writes()).toEqual([expect.objectContaining({
      body: { schemaVersion: 1, data: { mutationToken, action: 'approve', note: 'Ship it', analysisViewToken } },
    })]);

    const again = await run();
    await expect(runPromise(submissionApprove.run({ target, submissionId: ids.submission, apply: true }, again.context)))
      .resolves.toMatchObject({ data: { applied: false, releasePublicationId: ids.publication } });
    expect(fake.writes()).toHaveLength(1);
  });

  it('waits for a terminal publication and fails a failed one', async () => {
    const fake = workshop();
    const succeeded = await run();
    await expect(runPromise(publicationWait.run({ target, publicationId: ids.publication, timeoutSeconds: '5' }, succeeded.context)))
      .resolves.toMatchObject({ data: { status: 'succeeded', releaseId: ids.release } });

    fake.state.publication = 'failed';
    const failedRun = await run();
    await expect(runPromise(publicationWait.run({ target, publicationId: ids.publication, timeoutSeconds: '5' }, failedRun.context)))
      .rejects.toMatchObject({ status: 'failed', message: expect.stringContaining('ARTIFACT_UPLOAD_FAILED') });
    expect(failedRun.debug['wait-publication']).toEqual({
      operation: 'workshop.publication.status',
      input: { target, publicationId: ids.publication },
    });
  });

  it('verifies the downloaded release against the Registry identity and the local artifact', async () => {
    const fake = workshop();
    verified(regex);
    const { context, steps } = await run();
    const result = await runPromise(publicationVerify.run({ target, package: packageId, version: '1.0.0', artifact }, context));

    expect(result).toMatchObject({
      status: 'passed',
      data: { packageId, version: '1.0.0', registryGeneration: '7', sha256: artifactIdentity.sha256, entryId, signingKeyId: 'dymod-v1' },
    });
    expect(steps.map(({ name }) => name)).toEqual([
      'read-artifact', 'resolve-credential', 'read-key-registry', 'read-registry-release', 'download-artifact', 'verify-signature', 'compare-content',
    ]);
    expect(vi.mocked(verifyWorkshopDymodRelease).mock.calls[0]![1]).toMatchObject({
      release: { packageId, version: '1.0.0', artifact: artifactIdentity, releaseDocumentSha256: sha256(releaseDocumentBytes) },
    });
    // The operator token reaches only the Workshop API, never the Registry content or Blob hosts.
    expect(fake.requests.filter(({ authorization }) => authorization !== null).map(({ url }) => new URL(url).pathname))
      .toEqual(expect.arrayContaining(['/workshop/api/registry/dymod-keys']));
    expect(fake.requests.filter(({ url }) => !new URL(url).pathname.startsWith('/workshop/api/'))
      .every(({ authorization }) => authorization === null)).toBe(true);
  });

  it('fails when the downloaded bytes differ from the recorded SHA-256', async () => {
    const fake = workshop();
    fake.state.downloadBytes = new TextEncoder().encode('other dymod bytes');
    const { context, steps } = await run();
    await expect(runPromise(publicationVerify.run({ target, package: packageId, version: '1.0.0', artifact }, context)))
      .rejects.toMatchObject({ status: 'failed', message: expect.stringContaining('not the recorded') });
    expect(steps.at(-1)).toMatchObject({ name: 'download-artifact', status: 'failed' });
  });

  it('fails bytes the signed-archive verifier rejects', async () => {
    workshop();
    const { context, steps } = await run();
    await expect(runPromise(publicationVerify.run({ target, package: packageId, version: '1.0.0', artifact }, context)))
      .rejects.toMatchObject({ status: 'failed', message: expect.stringContaining('did not verify') });
    expect(steps.at(-1)).toMatchObject({ name: 'verify-signature', status: 'failed' });
  });

  it('fails when the signed Regex differs from the artifact', async () => {
    workshop();
    verified({ ...regex, replaceString: 'other' });
    const { context, steps } = await run();
    await expect(runPromise(publicationVerify.run({ target, package: packageId, version: '1.0.0', artifact }, context)))
      .rejects.toMatchObject({ status: 'failed', message: expect.stringContaining('differs from') });
    expect(steps.at(-1)).toMatchObject({ name: 'compare-content', status: 'failed' });
  });
});

describe('creator release', () => {
  const input = { target, draft: ids.draft, entryId, artifact };

  it('plans by reading only', async () => {
    const fake = workshop();
    const { context, steps } = await run();
    const result = await runPromise(release.run({ ...input, apply: false }, context));

    expect(result).toMatchObject({ status: 'passed', data: { applied: false, revision: 3, verified: false } });
    expect(steps.filter(({ status }) => status === 'skipped').map(({ name }) => name)).toEqual([
      'update-draft', 'validate-draft', 'submit-draft', 'approve-submission', 'wait-publication', 'verify-release',
    ]);
    expect(fake.writes()).toEqual([]);
  });

  it('runs every step through to the verified download', async () => {
    const fake = workshop();
    verified(regex);
    const { context, steps } = await run();
    const result = await runPromise(release.run({ ...input, apply: true }, context));

    expect(result).toMatchObject({
      status: 'passed',
      data: {
        applied: true,
        revision: 4,
        runId: ids.run,
        submissionId: ids.submission,
        releasePublicationId: ids.publication,
        packageId,
        version: '1.0.0',
        sha256: artifactIdentity.sha256,
        verified: true,
      },
    });
    expect(steps.map(({ name, status }) => `${name}:${status}`)).toEqual([
      'read-artifact:passed', 'resolve-credential:passed', 'read-draft:passed', 'update-draft:passed', 'validate-draft:passed',
      'submit-draft:passed', 'approve-submission:passed', 'wait-publication:passed', 'verify-release:passed',
    ]);
    expect(fake.writes().map(({ method, url }) => `${method} ${new URL(url).pathname.split('/').at(-1)}`)).toEqual([
      'POST upload-intents', 'PUT content', 'POST attach', 'POST validation-runs', 'POST submissions', 'POST decisions',
    ]);
  });

  it('resumes a submitted draft without repeating its writes', async () => {
    const fake = workshop();
    fake.state.stage = 'awaiting_review';
    fake.state.content = { ...regex };
    verified(regex);
    const { context, steps } = await run();
    await expect(runPromise(release.run({ ...input, apply: true }, context))).resolves.toMatchObject({
      data: { submissionId: ids.submission, releasePublicationId: ids.publication, verified: true },
    });
    expect(steps.filter(({ status }) => status === 'skipped').map(({ name }) => name)).toEqual(['update-draft', 'validate-draft', 'submit-draft']);
    expect(fake.writes().map(({ url }) => new URL(url).pathname.split('/').at(-1))).toEqual(['decisions']);
  });

  it.each([false, true])('refuses a rejected draft with apply=%s, whatever it holds', async (apply) => {
    const fake = workshop();
    fake.state.stage = 'rejected';
    fake.state.content = { ...regex };
    const { context } = await run();
    await expect(runPromise(release.run({ ...input, apply }, context))).rejects.toMatchObject({
      status: 'failed', message: expect.stringContaining(`Submission ${ids.submission} was rejected`),
    });
    expect(fake.writes()).toEqual([]);
  });

  it('refuses to continue a submitted draft whose content is not the artifact', async () => {
    const fake = workshop();
    fake.state.stage = 'awaiting_review';
    const { context, debug } = await run();
    await expect(runPromise(release.run({ ...input, apply: true }, context))).rejects.toMatchObject({ status: 'failed', message: expect.stringContaining('awaiting_review') });
    expect(debug['read-draft']).toMatchObject({ operation: 'creator.draft.get' });
    expect(fake.writes()).toEqual([]);
  });

  it('stops at the failed step and names the granular command that reproduces it', async () => {
    const fake = workshop();
    fake.state.gate = 'blocked';
    const { context, steps, debug } = await run();
    await expect(runPromise(release.run({ ...input, apply: true }, context))).rejects.toMatchObject({ status: 'failed' });
    expect(steps.at(-1)).toMatchObject({ name: 'validate-draft', status: 'failed' });
    expect(debug['validate-draft']).toEqual({ operation: 'workshop.draft.validate', input: { target, draft: ids.draft } });
    expect(fake.writes().map(({ method }) => method)).toEqual(['POST', 'PUT', 'POST', 'POST']);
  });
});
