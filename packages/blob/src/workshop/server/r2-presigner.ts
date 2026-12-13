import 'server-only';

import { AwsClient } from 'aws4fetch';
import * as Effect from 'effect/Effect';

import type { ServerOwnedBlobPathname } from '@daoyuan/blob/workshop';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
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

export type WorkshopR2PresignerOptions = Readonly<{
  /** The wall clock in epoch milliseconds; the expiry and the signature date both read it once. */
  now?: () => number;
}>;

/** SigV4's `X-Amz-Date` form: `20260724T120000Z`. */
function amzDatetime(epochMs: number): string {
  return new Date(epochMs).toISOString().replace(/[:-]|\.\d{3}/gu, '');
}

export function createWorkshopR2Presigner(
  config: WorkshopR2RuntimeConfig,
  { now: readNow = Date.now }: WorkshopR2PresignerOptions = {},
) {
  const client = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    service: 's3',
    region: 'auto',
    retries: 0,
  });

  function sign(
    pathname: ServerOwnedBlobPathname | string,
    validUntilMs: number,
  ): Promise<Request> {
    return runPromise(Effect.gen(function* () {
      const now = readNow();
      const expiresInSeconds = Math.ceil((validUntilMs - now) / 1_000);
      if (
        !Number.isSafeInteger(validUntilMs)
        || expiresInSeconds <= 0
        || expiresInSeconds > 3_600
      ) {
        return yield* Effect.fail(new TypeError('R2 capability expiry is invalid'));
      }
      const url = s3ObjectUrl(config, config.privateBucketName, pathname);
      url.searchParams.set('X-Amz-Expires', String(expiresInSeconds));
      return yield* portStep(() => client.sign(url, {
        method: 'GET',
        aws: {
          datetime: amzDatetime(now),
          allHeaders: true,
          signQuery: true,
        },
      }));
    }));
  }

  return Object.freeze({
    privateObjectUrl(pathname: ServerOwnedBlobPathname | string) {
      return s3ObjectUrl(config, config.privateBucketName, pathname).toString();
    },
    signGet(
      pathname: ServerOwnedBlobPathname | string,
      validUntilMs: number,
    ) {
      return sign(pathname, validUntilMs);
    },
  });
}
