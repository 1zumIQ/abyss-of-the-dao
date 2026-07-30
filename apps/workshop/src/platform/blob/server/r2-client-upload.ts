import 'server-only';

import { createHmac, timingSafeEqual } from 'node:crypto';

import { z } from 'zod';

import {
  workshopR2ClientUploadGrantSchemaV1,
} from '@/platform/blob/client';
import {
  workshopPublicDownloadUrl,
  type WorkshopClientUploadPolicy,
  type WorkshopClientUploadRequest,
  type WorkshopClientUploadResult,
  type WorkshopBlobMetadata,
} from '@/platform/blob';
import { WorkshopBlobProtocolError } from './errors';
import { createWorkshopR2Presigner } from './r2-presigner';
import type { WorkshopR2RuntimeConfig } from './r2-runtime-config';

const pathnameSchema = z.string().min(1).max(1_024).regex(/^[^\u0000\r\n]+$/u);
const textSchema = z.string().min(1).max(4_096);
const contentTypeSchema = z.string().min(1).max(255).regex(
  /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/iu,
);
const generateBodySchema = z.strictObject({
  type: z.literal('blob.generate-client-token'),
  payload: z.strictObject({
    pathname: pathnameSchema,
    clientPayload: textSchema.nullable(),
    multipart: z.literal(false),
    contentType: contentTypeSchema,
  }),
});
const completionBodySchema = z.strictObject({
  type: z.literal('blob.upload-completed'),
  payload: z.strictObject({
    blob: z.strictObject({
      pathname: pathnameSchema,
      url: z.url().max(4_096),
      downloadUrl: z.url().max(4_096),
      contentType: contentTypeSchema,
      contentDisposition: textSchema,
      etag: textSchema,
    }),
    tokenPayload: textSchema,
  }),
});
const callbackClaimSchema = z.strictObject({
  schemaVersion: z.literal(1),
  pathname: pathnameSchema,
  tokenPayload: textSchema,
  contentType: contentTypeSchema,
  maximumSizeInBytes: z.number().int().positive().safe(),
  validUntil: z.number().int().positive().safe(),
});
const policySchema = z.strictObject({
  pathname: pathnameSchema,
  allowedContentTypes: z.array(contentTypeSchema).min(1).max(16),
  maximumSizeInBytes: z.number().int().positive().safe(),
  validUntil: z.number().int().positive().safe(),
  tokenPayload: textSchema,
  callbackUrl: z.url().max(2_048),
});

type CallbackClaim = z.infer<typeof callbackClaimSchema>;

function encodeClaim(claim: CallbackClaim, hmacKey: string): string {
  const payload = Buffer.from(JSON.stringify(callbackClaimSchema.parse(claim))).toString(
    'base64url',
  );
  const signature = createHmac('sha256', hmacKey).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

function decodeClaim(token: string, hmacKey: string, now: number): CallbackClaim {
  const [payload, suppliedSignature, extra] = token.split('.');
  if (!payload || !suppliedSignature || extra !== undefined) {
    throw new WorkshopBlobProtocolError('request');
  }
  const expectedSignature = createHmac('sha256', hmacKey)
    .update(payload)
    .digest();
  let actualSignature: Buffer;
  try {
    actualSignature = Buffer.from(suppliedSignature, 'base64url');
  } catch {
    throw new WorkshopBlobProtocolError('request');
  }
  if (
    actualSignature.byteLength !== expectedSignature.byteLength
    || !timingSafeEqual(actualSignature, expectedSignature)
  ) {
    throw new WorkshopBlobProtocolError('request');
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    throw new WorkshopBlobProtocolError('request');
  }
  const claim = callbackClaimSchema.safeParse(decoded);
  if (!claim.success || claim.data.validUntil < now) {
    throw new WorkshopBlobProtocolError('request');
  }
  return claim.data;
}

function requirePolicy(
  raw: WorkshopClientUploadPolicy,
  input: z.infer<typeof generateBodySchema>,
  now: number,
): z.infer<typeof policySchema> {
  const parsed = policySchema.safeParse(raw);
  if (
    !parsed.success
    || parsed.data.pathname !== input.payload.pathname
    || parsed.data.tokenPayload !== input.payload.clientPayload
    || !parsed.data.allowedContentTypes.includes(input.payload.contentType)
    || parsed.data.validUntil <= now
    || parsed.data.validUntil > now + 10 * 60 * 1_000
  ) {
    throw new WorkshopBlobProtocolError('policy');
  }
  return parsed.data;
}

function bearerToken(request: Request): string {
  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) {
    throw new WorkshopBlobProtocolError('request');
  }
  const token = authorization.slice('Bearer '.length);
  if (token.length === 0 || token.length > 8_192) {
    throw new WorkshopBlobProtocolError('request');
  }
  return token;
}

function sameCompletedObject(
  metadata: WorkshopBlobMetadata<'private'>,
  body: z.infer<typeof completionBodySchema>,
  claim: CallbackClaim,
  stableObjectUrl: string,
): boolean {
  const supplied = body.payload.blob;
  return supplied.pathname === claim.pathname
    && body.payload.tokenPayload === claim.tokenPayload
    && supplied.url === stableObjectUrl
    && supplied.downloadUrl === workshopPublicDownloadUrl(stableObjectUrl)
    && supplied.contentType === claim.contentType
    && supplied.contentDisposition === 'inline'
    && supplied.etag.replace(/^"|"$/gu, '') === metadata.etag.replace(/^"|"$/gu, '')
    && metadata.pathname === claim.pathname
    && metadata.contentType === claim.contentType
    && metadata.size > 0
    && metadata.size <= claim.maximumSizeInBytes;
}

export function createWorkshopR2ClientUploadHandler(options: Readonly<{
  config: WorkshopR2RuntimeConfig;
  head: (pathname: string) => Promise<WorkshopBlobMetadata<'private'> | null>;
  now?: () => number;
}>): (input: WorkshopClientUploadRequest) => Promise<WorkshopClientUploadResult> {
  const now = options.now ?? Date.now;
  const presigner = createWorkshopR2Presigner(options.config);

  return async (request) => {
    const generate = generateBodySchema.safeParse(request.body);
    if (generate.success) {
      const policy = requirePolicy(
        await request.authorize(
          generate.data.payload.pathname,
          generate.data.payload.clientPayload,
          false,
          { signal: request.signal ?? request.request.signal },
        ),
        generate.data,
        now(),
      );
      const claim = callbackClaimSchema.parse({
        schemaVersion: 1,
        pathname: policy.pathname,
        tokenPayload: policy.tokenPayload,
        contentType: generate.data.payload.contentType,
        maximumSizeInBytes: policy.maximumSizeInBytes,
        validUntil: policy.validUntil,
      });
      const authorization = `Bearer ${encodeClaim(
        claim,
        options.config.uploadCallbackHmacKey,
      )}`;
      const signed = await presigner.signPut(
        policy.pathname,
        claim.contentType,
        claim.validUntil,
      );
      const stableObjectUrl = presigner.privateObjectUrl(policy.pathname);
      const grant = workshopR2ClientUploadGrantSchemaV1.parse({
        schemaVersion: 1,
        pathname: policy.pathname,
        uploadUrl: signed.url,
        contentType: claim.contentType,
        headers: {
          'Content-Type': claim.contentType,
          'If-None-Match': '*',
        },
        callback: {
          url: policy.callbackUrl,
          authorization,
        },
        tokenPayload: policy.tokenPayload,
        stableObjectUrl,
        stableDownloadUrl: workshopPublicDownloadUrl(stableObjectUrl),
        validUntil: claim.validUntil,
      });
      return Object.freeze({
        type: 'blob.generate-client-token' as const,
        clientToken: JSON.stringify(grant),
      });
    }

    const completed = completionBodySchema.safeParse(request.body);
    if (!completed.success) throw new WorkshopBlobProtocolError('request');
    const claim = decodeClaim(
      bearerToken(request.request),
      options.config.uploadCallbackHmacKey,
      now(),
    );
    const metadata = await options.head(claim.pathname);
    const stableObjectUrl = presigner.privateObjectUrl(claim.pathname);
    if (
      metadata === null
      || !sameCompletedObject(metadata, completed.data, claim, stableObjectUrl)
    ) {
      throw new WorkshopBlobProtocolError('provider');
    }
    await request.completed({
      blob: Object.freeze({
        pathname: metadata.pathname,
        url: metadata.url,
        contentType: metadata.contentType,
        contentDisposition: metadata.contentDisposition,
        etag: metadata.etag,
      }),
      tokenPayload: claim.tokenPayload,
    }, { signal: request.signal ?? request.request.signal });
    return Object.freeze({
      type: 'blob.upload-completed' as const,
      response: 'ok' as const,
    });
  };
}
