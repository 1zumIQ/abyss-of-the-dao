import 'server-only';

import { headers as requestHeaders } from 'next/headers';
import { normalizeVersionKey } from '@daoyuan/catalog/versioning';

import {
  modalRouteDescriptorAssetPath,
  modalRouteDescriptorCodec,
  type ModalRouteDescriptorHint,
} from '@/modules/catalog/client-data/domain';
import { hasVinextFlightVariant } from './flight-request';

const CHARACTER_ROUTE_PATTERN = /^\/(v\d+)\/characters\/([^/]+)$/u;
const MODAL_DESCRIPTOR_HEADER = 'X-Daoyuan-Modal-Descriptor';
const MODAL_DESCRIPTOR_MAX_BYTES = 16 * 1_024;

type AssetFetcher = Readonly<{
  fetch(request: Request): Promise<Response>;
}>;

function decodeRouteName(value: string): string | null {
  try {
    const decoded = decodeURIComponent(value).trim();
    return decoded && !/[\\/\u0000-\u001f\u007f]/u.test(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

function parseCharacterRoute(request: Request) {
  const match = CHARACTER_ROUTE_PATTERN.exec(new URL(request.url).pathname);
  if (!match) return null;
  const version = normalizeVersionKey(match[1]);
  const routeName = decodeRouteName(match[2] ?? '');
  return version && routeName ? { version, routeName } : null;
}

function encodeBase64Url(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}

function decodeBase64Url(value: string): string {
  if (!/^[A-Za-z0-9_-]+$/u.test(value)) throw new Error('Invalid modal descriptor header');
  const normalized = value.replaceAll('-', '+').replaceAll('_', '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

function withDescriptorHeader(request: Request, encoded: string | null): Request {
  const headers = new Headers(request.headers);
  headers.delete(MODAL_DESCRIPTOR_HEADER);
  if (encoded) headers.set(MODAL_DESCRIPTOR_HEADER, encoded);
  return new Request(request, { headers });
}

function descriptorFailureResponse(): Response {
  return new Response(null, {
    status: 503,
    headers: {
      'Cache-Control': 'no-store',
      'Cloudflare-CDN-Cache-Control': 'no-store',
      'X-Daoyuan-Zone': 'wiki',
    },
  });
}

/**
 * Replace any caller-supplied descriptor header, then attach one validated
 * build artifact for contextual character Flight requests. The downstream
 * RSC route only decodes this compact value; it never rebuilds projections.
 */
export async function prepareModalDescriptorRequest(
  request: Request,
  assets: AssetFetcher,
): Promise<Request | Response> {
  const sanitizedRequest = withDescriptorHeader(request, null);
  if (
    (request.method !== 'GET' && request.method !== 'HEAD')
    || request.headers.get('RSC') !== '1'
    || !hasVinextFlightVariant(request.headers)
  ) {
    return sanitizedRequest;
  }

  const route = parseCharacterRoute(request);
  if (!route) return sanitizedRequest;

  const assetUrl = new URL(request.url);
  assetUrl.pathname = modalRouteDescriptorAssetPath(route.version, route.routeName);
  assetUrl.search = '';
  const response = await assets.fetch(new Request(assetUrl, { method: 'GET' }));
  let descriptor = response.status === 404
    ? modalRouteDescriptorCodec.encode({
      sourceVersion: route.version,
      routeName: route.routeName,
      resolution: null,
    })
    : null;

  if (response.ok) {
    const length = Number(response.headers.get('Content-Length'));
    if (Number.isFinite(length) && length > MODAL_DESCRIPTOR_MAX_BYTES) {
      await response.body?.cancel();
      return descriptorFailureResponse();
    }
    const body = await response.text();
    if (new TextEncoder().encode(body).byteLength > MODAL_DESCRIPTOR_MAX_BYTES) {
      return descriptorFailureResponse();
    }
    const decoded = modalRouteDescriptorCodec.safeDecodeJson(body);
    if (!decoded.success) return descriptorFailureResponse();
    descriptor = decoded.data;
  } else {
    await response.body?.cancel();
  }

  if (
    !descriptor
    || descriptor.data.sourceVersion !== route.version
    || descriptor.data.routeName !== route.routeName
  ) {
    return descriptorFailureResponse();
  }

  return withDescriptorHeader(
    sanitizedRequest,
    encodeBase64Url(modalRouteDescriptorCodec.encodeJson(descriptor.data)),
  );
}

export function decodeTrustedModalRouteDescriptor(
  headers: Pick<Headers, 'get'>,
  params: Readonly<{ version: string; name: string }>,
): ModalRouteDescriptorHint | null {
  const encoded = headers.get(MODAL_DESCRIPTOR_HEADER);
  if (!encoded) return null;
  const version = normalizeVersionKey(params.version);
  const routeName = decodeRouteName(params.name);
  if (!version || !routeName) throw new Error('Invalid modal descriptor route identity');

  const decoded = modalRouteDescriptorCodec.decodeJson(decodeBase64Url(encoded));
  if (
    decoded.data.sourceVersion !== version
    || decoded.data.routeName !== routeName
  ) {
    throw new Error('Modal descriptor route identity mismatch');
  }
  return { resolution: decoded.data.resolution };
}

export async function readTrustedModalRouteDescriptor(
  params: Readonly<{ version: string; name: string }>,
): Promise<ModalRouteDescriptorHint | null> {
  return decodeTrustedModalRouteDescriptor(await requestHeaders(), params);
}

export function rejectDirectModalDescriptorRequest(request: Request): Response | null {
  const pathname = new URL(request.url).pathname;
  if (
    pathname !== '/_daoyuan/modal-descriptor'
    && !pathname.startsWith('/_daoyuan/modal-descriptor/')
  ) {
    return null;
  }
  return new Response(null, {
    status: 404,
    headers: {
      'Cache-Control': 'no-store',
      'Cloudflare-CDN-Cache-Control': 'no-store',
    },
  });
}
