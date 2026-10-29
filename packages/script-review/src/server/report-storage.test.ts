import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import type { WorkshopBlobMetadata } from '@daoyuan/blob/workshop';
import { WorkshopBlobPreconditionFailedError } from '@daoyuan/blob/workshop/server';
import type { ScriptReviewReportDataV1 } from '@daoyuan/script-review/domain/report';

import type { ScriptReviewReportDescriptor } from './persistence';
import {
  readScriptReviewReport,
  ScriptReviewReportIntegrityError,
  ScriptReviewReportTooLargeError,
  writeScriptReviewReport,
  type ScriptReviewReportStore,
} from './report-storage';

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac30002';
const submissionId = '019b1022-8a8e-7a86-96e8-3d458ac30007';
const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac30101';
const snapshotHash = 'b'.repeat(64);

function failedReport(overrides: Partial<ScriptReviewReportDataV1> = {}): ScriptReviewReportDataV1 {
  return {
    attemptId,
    submissionId,
    snapshotHash,
    stages: {
      precheck: { outcome: 'succeeded' },
      original_scan: { outcome: 'failed', detail: 'Sandbox unavailable' },
      deobfuscation: { outcome: 'not_attempted' },
      derived_scan: { outcome: 'not_applicable' },
      classification: { outcome: 'failed' },
      agent_review: { outcome: 'not_attempted' },
    },
    configuration: {
      reviewConfigurationId: 'script-review-v1',
      agentBypassThreshold: 1,
      tools: [],
      models: [],
      references: [],
    },
    classification: null,
    agent: { kind: 'not_run', reason: 'Analysis stopped before Agent review' },
    overallReview: null,
    comments: [],
    ...overrides,
  };
}

function failedAttempt(report: ScriptReviewReportDescriptor) {
  return {
    attemptId,
    submissionId,
    packageRecordId,
    snapshotHash,
    status: 'failed',
    reviewConfigurationId: 'script-review-v1',
    agentBypassThreshold: 1,
    report,
  } as const;
}

type StoredObject = { bytes: Buffer; contentType: string; etag: string };

function createMemoryReportStore(options: Readonly<{ loseWriteResponse?: boolean }> = {}) {
  const objects = new Map<string, StoredObject>();
  const metadata = (pathname: string, object: StoredObject): WorkshopBlobMetadata<'private'> => ({
    pathname,
    url: `https://private.example.test/${pathname}`,
    contentType: object.contentType,
    contentDisposition: 'inline',
    cacheControl: 'private, max-age=31536000',
    etag: object.etag,
    size: object.bytes.byteLength,
    uploadedAt: new Date('2026-10-28T00:00:00Z'),
  });
  const store = {
    async put(input) {
      if (objects.has(input.pathname)) throw new WorkshopBlobPreconditionFailedError();
      const bytes = Buffer.from(input.body as string, 'utf8');
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      if (input.expectedSha256 !== sha256) throw new Error('Checksum mismatch');
      const object = { bytes, contentType: input.contentType, etag: `"${sha256}"` };
      objects.set(input.pathname, object);
      if (options.loseWriteResponse) throw new Error('Lost write response');
      const { url, contentType, contentDisposition, etag } = metadata(input.pathname, object);
      return { pathname: input.pathname, url, contentType, contentDisposition, etag, verifiedSha256: sha256 };
    },
    async head(pathname) {
      const object = objects.get(pathname);
      return object ? metadata(pathname, object) : null;
    },
    async get(pathname) {
      const object = objects.get(pathname);
      if (!object) return null;
      return {
        stream: new Blob([new Uint8Array(object.bytes)]).stream(),
        metadata: metadata(pathname, object),
      };
    },
  } satisfies ScriptReviewReportStore;
  return { store, objects };
}

describe('Script Review report storage', () => {
  it('stores canonical report bytes once and reads them back verified', async () => {
    const { store, objects } = createMemoryReportStore();
    const descriptor = await writeScriptReviewReport(store, {
      packageRecordId,
      report: failedReport(),
    });
    expect(descriptor.pathname).toBe(
      `packages/${packageRecordId}/submissions/${submissionId}/script-review/${attemptId}/report.json`,
    );
    const stored = objects.get(descriptor.pathname)!;
    expect(descriptor.byteLength).toBe(stored.bytes.byteLength);
    expect(descriptor.sha256).toBe(createHash('sha256').update(stored.bytes).digest('hex'));

    await expect(readScriptReviewReport(store, failedAttempt(descriptor)))
      .resolves.toEqual(failedReport());
  });

  it('accepts only the identical object after a lost write response', async () => {
    const lossy = createMemoryReportStore({ loseWriteResponse: true });
    await expect(writeScriptReviewReport(lossy.store, { packageRecordId, report: failedReport() }))
      .rejects.toThrow('Lost write response');
    const { store, objects } = createMemoryReportStore();
    for (const [pathname, object] of lossy.objects) objects.set(pathname, object);

    const replayed = await writeScriptReviewReport(store, { packageRecordId, report: failedReport() });
    expect(replayed.etag).toBe(objects.get(replayed.pathname)!.etag);
    await expect(writeScriptReviewReport(store, {
      packageRecordId,
      report: failedReport({ agent: { kind: 'not_run', reason: 'Different evidence' } }),
    })).rejects.toBeInstanceOf(ScriptReviewReportIntegrityError);
  });

  it('rejects tampered bytes and reports that do not match their attempt', async () => {
    const { store, objects } = createMemoryReportStore();
    const descriptor = await writeScriptReviewReport(store, { packageRecordId, report: failedReport() });
    await expect(readScriptReviewReport(store, {
      ...failedAttempt(descriptor),
      snapshotHash: 'f'.repeat(64),
    })).rejects.toThrow('does not match its attempt');
    await expect(readScriptReviewReport(store, {
      ...failedAttempt(descriptor),
      agentBypassThreshold: 0.5,
    })).rejects.toThrow('does not match its attempt');
    await expect(readScriptReviewReport(store, {
      ...failedAttempt(descriptor),
      status: 'completed',
    })).rejects.toThrow('does not match its attempt');

    const stored = objects.get(descriptor.pathname)!;
    const tampered = Buffer.from(stored.bytes.toString('utf8').replace('Sandbox', 'Sandbax'), 'utf8');
    objects.set(descriptor.pathname, { ...stored, bytes: tampered });
    await expect(readScriptReviewReport(store, failedAttempt(descriptor)))
      .rejects.toThrow('do not match their hash');
  });

  it('refuses a report beyond its stored byte limit', async () => {
    const { store, objects } = createMemoryReportStore();
    const scripts = Array.from({ length: 2_000 }, (_, index) => ({
      entryId: `entry_019b1022-8a8e-7a86-96e8-${index.toString(16).padStart(12, '0')}`,
      risks: Array.from({ length: 32 }, (_, question) => ({
        questionId: `publishing_risk_${question}`,
        probability: 0.5,
      })),
    }));
    const report = failedReport();
    await expect(writeScriptReviewReport(store, {
      packageRecordId,
      report: {
        ...report,
        stages: { ...report.stages, classification: { outcome: 'succeeded' } },
        classification: { questionSetId: 'script-review-risk-v1', scripts, bypassScore: 0.5 },
      },
    })).rejects.toBeInstanceOf(ScriptReviewReportTooLargeError);
    expect(objects.size).toBe(0);
  });
});
