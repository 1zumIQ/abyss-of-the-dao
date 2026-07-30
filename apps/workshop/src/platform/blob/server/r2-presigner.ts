import 'server-only';

import { AwsClient } from 'aws4fetch';

import type { ServerOwnedBlobPathname } from '@/platform/blob';
import type { WorkshopR2RuntimeConfig } from './r2-runtime-config';

function s3ObjectUrl(
  config: WorkshopR2RuntimeConfig,
  bucketName: string,
  pathname: ServerOwnedBlobPathname | string,
): URL {
  return new URL(
    `/${bucketName}/${pathname}`,
    `https://${config.accountId}.r2.cloudflarestorage.com`,
  );
}

export function createWorkshopR2Presigner(config: WorkshopR2RuntimeConfig) {
  const client = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    service: 's3',
    region: 'auto',
    retries: 0,
  });

  async function sign(
    pathname: ServerOwnedBlobPathname | string,
    method: 'GET' | 'PUT',
    validUntilMs: number,
    headers?: HeadersInit,
  ): Promise<Request> {
    const now = Date.now();
    const expiresInSeconds = Math.ceil((validUntilMs - now) / 1_000);
    if (
      !Number.isSafeInteger(validUntilMs)
      || expiresInSeconds <= 0
      || expiresInSeconds > 3_600
    ) {
      throw new TypeError('R2 capability expiry is invalid');
    }
    const url = s3ObjectUrl(config, config.privateBucketName, pathname);
    url.searchParams.set('X-Amz-Expires', String(expiresInSeconds));
    return client.sign(url, {
      method,
      headers,
      aws: {
        allHeaders: true,
        signQuery: true,
      },
    });
  }

  return Object.freeze({
    privateObjectUrl(pathname: ServerOwnedBlobPathname | string) {
      return s3ObjectUrl(config, config.privateBucketName, pathname).toString();
    },
    signGet(
      pathname: ServerOwnedBlobPathname | string,
      validUntilMs: number,
    ) {
      return sign(pathname, 'GET', validUntilMs);
    },
    signPut(
      pathname: ServerOwnedBlobPathname | string,
      contentType: string,
      validUntilMs: number,
    ) {
      return sign(pathname, 'PUT', validUntilMs, {
        'Content-Type': contentType,
        'If-None-Match': '*',
      });
    },
  });
}
