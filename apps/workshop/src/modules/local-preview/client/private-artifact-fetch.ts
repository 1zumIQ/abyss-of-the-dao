'use client';

import {
  workshopTavernArtifactTransferSchemaV1,
  workshopTavernReleaseIdentitySchemaV1,
  type WorkshopTavernArtifactTransferV1,
  type WorkshopTavernReleaseIdentityV1,
} from '@daoyuan/catalog/embed/protocol';

import { DYMOD_MAX_ARTIFACT_BYTES } from '@/modules/dymod/domain';
import {
  artifactDownloadCapabilityResponseCodec,
  registryArtifactDownloadApiPath,
} from '@/modules/registry/domain';

const CAPABILITY_RESPONSE_MAX_BYTES = 16 * 1_024;
const DYMOD_MEDIA_TYPE = 'application/vnd.daoyuan.dymod+zip';

export type WorkshopArtifactCapabilityRequestAuthorizer = (
  request: Request,
  context: Readonly<{
    method: 'GET';
    canonicalUrl: string;
  }>,
) => Request | Promise<Request>;

export type WorkshopPrivateArtifactFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

export type WorkshopPrivateArtifactClient = Readonly<{
  download(input: Readonly<{
    release: WorkshopTavernReleaseIdentityV1;
    releaseDocumentBytes: Uint8Array;
    signal?: AbortSignal;
  }>): Promise<WorkshopTavernArtifactTransferV1>;
}>;

export class WorkshopPrivateArtifactReadError extends Error {
  readonly code = 'WORKSHOP_PRIVATE_ARTIFACT_READ_FAILED' as const;

  constructor() {
    super('Workshop artifact could not be read');
    this.name = 'WorkshopPrivateArtifactReadError';
  }
}

function exactOrigin(value: string): string {
  try {
    const url = new URL(value);
    if (
      (url.protocol !== 'https:' && url.protocol !== 'http:')
      || url.origin !== value
      || url.username !== ''
      || url.password !== ''
    ) {
      throw new TypeError();
    }
    return url.origin;
  } catch {
    throw new WorkshopPrivateArtifactReadError();
  }
}

function fetchPort(
  candidate: WorkshopPrivateArtifactFetch | undefined,
): WorkshopPrivateArtifactFetch {
  if (candidate) return candidate;
  if (typeof globalThis.fetch !== 'function') {
    throw new WorkshopPrivateArtifactReadError();
  }
  return globalThis.fetch.bind(globalThis);
}

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes]
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const owned = Uint8Array.from(bytes);
  return bytesToHex(new Uint8Array(
    await globalThis.crypto.subtle.digest('SHA-256', owned.buffer),
  ));
}

function mediaType(response: Response): string | null {
  return response.headers.get('content-type')
    ?.split(';', 1)[0]
    ?.trim()
    .toLowerCase() ?? null;
}

async function readBoundedBytes(
  response: Response,
  maximumBytes: number,
  exactBytes?: number,
): Promise<Uint8Array> {
  const contentLength = response.headers.get('content-length');
  const contentEncoding = response.headers.get('content-encoding')
    ?.trim()
    .toLowerCase();
  if (contentLength !== null) {
    if (!/^(?:0|[1-9][0-9]*)$/u.test(contentLength)) {
      throw new WorkshopPrivateArtifactReadError();
    }
    const parsed = Number(contentLength);
    if (
      !Number.isSafeInteger(parsed)
      || parsed > maximumBytes
      || (
        exactBytes !== undefined
        && (
          contentEncoding === undefined
          || contentEncoding === ''
          || contentEncoding === 'identity'
        )
        && parsed !== exactBytes
      )
    ) {
      throw new WorkshopPrivateArtifactReadError();
    }
  }
  const reader = response.body?.getReader();
  if (!reader) throw new WorkshopPrivateArtifactReadError();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      if (!(result.value instanceof Uint8Array)) {
        throw new WorkshopPrivateArtifactReadError();
      }
      length += result.value.byteLength;
      if (length > maximumBytes) {
        throw new WorkshopPrivateArtifactReadError();
      }
      chunks.push(Uint8Array.from(result.value));
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    if (error instanceof WorkshopPrivateArtifactReadError) throw error;
    throw new WorkshopPrivateArtifactReadError();
  } finally {
    reader.releaseLock();
  }
  if (exactBytes !== undefined && length !== exactBytes) {
    throw new WorkshopPrivateArtifactReadError();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function assertAuthorizedCanonicalRequest(
  input: unknown,
  canonicalUrl: string,
): Request {
  if (
    !(input instanceof Request)
    || input.url !== canonicalUrl
    || input.method !== 'GET'
    || input.body !== null
  ) {
    throw new WorkshopPrivateArtifactReadError();
  }
  return new Request(canonicalUrl, {
    method: 'GET',
    credentials: 'include',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    signal: input.signal,
    headers: input.headers,
  });
}

function capabilityMatchesRelease(
  release: WorkshopTavernReleaseIdentityV1,
  capability: ReturnType<
    typeof artifactDownloadCapabilityResponseCodec.decode
  >['data'],
): boolean {
  return capability.packageId === release.packageId
    && capability.version === release.version
    && capability.artifact.sha256 === release.artifact.sha256
    && capability.artifact.byteLength === release.artifact.byteLength
    && capability.artifact.mediaType === release.artifact.mediaType;
}

/**
 * The authorizer is the only seam that the shared browser DPoP facade needs
 * to fill after its policy work lands. This module owns no policy identifier,
 * claims, token cache, or OAuth coordination.
 */
export function createWorkshopPrivateArtifactClient(options: Readonly<{
  origin?: string;
  fetch?: WorkshopPrivateArtifactFetch;
  authorizeRequest?: WorkshopArtifactCapabilityRequestAuthorizer;
  now?: () => number;
}> = {}): WorkshopPrivateArtifactClient {
  const origin = exactOrigin(
    options.origin
      ?? (typeof location === 'undefined' ? '' : location.origin),
  );
  const requestFetch = fetchPort(options.fetch);
  const now = options.now ?? Date.now;

  return Object.freeze({
    async download(rawInput) {
      try {
        const release = workshopTavernReleaseIdentitySchemaV1.parse(
          rawInput.release,
        );
        if (
          !(rawInput.releaseDocumentBytes instanceof Uint8Array)
          || release.artifact.byteLength > DYMOD_MAX_ARTIFACT_BYTES
          || await sha256(rawInput.releaseDocumentBytes)
            !== release.releaseDocumentSha256
        ) {
          throw new WorkshopPrivateArtifactReadError();
        }
        const canonicalUrl = new URL(
          registryArtifactDownloadApiPath(
            release.packageId,
            release.version,
          ),
          origin,
        ).toString();
        const canonicalRequest = new Request(canonicalUrl, {
          method: 'GET',
          credentials: 'include',
          redirect: 'error',
          referrerPolicy: 'no-referrer',
          cache: 'no-store',
          signal: rawInput.signal,
          headers: { Accept: 'application/json' },
        });
        const authorized = assertAuthorizedCanonicalRequest(
          options.authorizeRequest
            ? await options.authorizeRequest(canonicalRequest, {
              method: 'GET',
              canonicalUrl,
            })
            : canonicalRequest,
          canonicalUrl,
        );
        const capabilityResponse = await requestFetch(authorized);
        if (
          !capabilityResponse.ok
          || capabilityResponse.status !== 200
          || capabilityResponse.redirected
          || capabilityResponse.type === 'opaqueredirect'
          || mediaType(capabilityResponse) !== 'application/json'
        ) {
          throw new WorkshopPrivateArtifactReadError();
        }
        const capabilityBytes = await readBoundedBytes(
          capabilityResponse,
          CAPABILITY_RESPONSE_MAX_BYTES,
        );
        let capabilityInput: unknown;
        try {
          capabilityInput = JSON.parse(
            new TextDecoder('utf-8', { fatal: true }).decode(capabilityBytes),
          );
        } catch {
          throw new WorkshopPrivateArtifactReadError();
        }
        const capability =
          artifactDownloadCapabilityResponseCodec.decode(capabilityInput).data;
        if (
          !capabilityMatchesRelease(release, capability)
          || Date.parse(capability.download.validUntil) <= now()
        ) {
          throw new WorkshopPrivateArtifactReadError();
        }

        const artifactResponse = await requestFetch(
          new Request(capability.download.url, {
            method: 'GET',
            credentials: 'omit',
            redirect: 'error',
            referrerPolicy: 'no-referrer',
            cache: 'no-store',
            signal: rawInput.signal,
            headers: { Accept: DYMOD_MEDIA_TYPE },
          }),
        );
        if (
          !artifactResponse.ok
          || artifactResponse.status !== 200
          || artifactResponse.redirected
          || artifactResponse.type === 'opaqueredirect'
          || mediaType(artifactResponse) !== DYMOD_MEDIA_TYPE
        ) {
          throw new WorkshopPrivateArtifactReadError();
        }
        const artifactBytes = await readBoundedBytes(
          artifactResponse,
          release.artifact.byteLength,
          release.artifact.byteLength,
        );
        if (await sha256(artifactBytes) !== release.artifact.sha256) {
          throw new WorkshopPrivateArtifactReadError();
        }
        return workshopTavernArtifactTransferSchemaV1.parse({
          release: {
            ...release,
            signingKeyId: capability.signingKeyId,
          },
          releaseDocumentBytes: Uint8Array.from(
            rawInput.releaseDocumentBytes,
          ),
          artifactBytes,
        });
      } catch (error) {
        if (error instanceof WorkshopPrivateArtifactReadError) throw error;
        throw new WorkshopPrivateArtifactReadError();
      }
    },
  });
}
