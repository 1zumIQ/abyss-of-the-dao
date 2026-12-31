import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server';
import { NextRequest } from 'next/server';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { WORKSHOP_OPENING_PRESETS_EMBED_PATH } from '@daoyuan/content/workshop-identity';
import { REGISTRY_DISCOVERY_PATH_V1 } from '@daoyuan/domain/registry/authority';
import { config as proxyConfig } from '@/proxy';

import { matchesMiddleware } from '../../../node_modules/vinext/dist/server/middleware-matcher.js';
import {
  classifyWorkshopAccessRequest,
  createWorkshopAccessProxy,
  WORKSHOP_ACCESS_GATE_DENIED_PATH,
  WORKSHOP_AUTH_SESSION_PATH,
  WORKSHOP_HEALTHZ_PATH,
  WORKSHOP_OPERATOR_ROOT_PATH,
  WORKSHOP_READINESS_ROOT_PATH,
  type WorkshopAccessRouteClass,
} from './proxy';

const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] as const;
const READ_METHODS = new Set<string>(['GET', 'HEAD']);
const READ_ONLY_CLASSES = new Set<WorkshopAccessRouteClass>([
  'registry-public-read',
  'registry-preview-consumer',
  'registry-artifact-consumer',
  'consumer-preview-document',
  'public-reference-read',
]);

/** The registered public Registry GET routes; `:` marks one dynamic segment. */
const PUBLIC_READ_TEMPLATES = [
  'downloads/rankings',
  'downloads/counts',
  'packages',
  'packages/:',
  'packages/:/downloads',
  'packages/:/wiki',
  'packages/:/releases',
  'packages/:/releases/:',
  'packages/:/releases/:/readme',
  'packages/:/releases/:/readme/raw',
  'packages/:/releases/:/entries',
  'packages/:/releases/:/browse',
  'packages/:/releases/:/assets',
  'packages/:/releases/:/relations',
  'publishers/:',
  'publishers/:/packages',
  'targets',
].map((template) => template.split('/'));
const PREVIEW_READ_TEMPLATES = ['opening-directory', 'packages/:/releases/:/entries/:/preview']
  .map((template) => template.split('/'));
const ARTIFACT_TEMPLATE = 'packages/:/releases/:/artifact'.split('/');

function matchesTemplate(segments: readonly string[], template: readonly string[]): boolean {
  return segments.length === template.length
    && template.every((part, index) => (part === ':' ? segments[index]!.length > 0 : segments[index] === part));
}

const REGISTRY_ROOT = '/workshop/api/registry';
const segmentArb = fc.oneof(
  { weight: 3, arbitrary: fc.constantFrom(
    'packages', 'releases', 'downloads', 'rankings', 'counts', 'wiki', 'readme', 'raw', 'entries',
    'assets', 'relations', 'browse', 'publishers', 'targets', 'artifact', 'preview', 'opening-directory', 'dymod-keys',
  ) },
  { weight: 2, arbitrary: fc.stringMatching(/^[a-z0-9.@%_-]{1,8}$/u) },
  { weight: 1, arbitrary: fc.constant('') },
);
const registryPathArb = fc.tuple(fc.array(segmentArb, { maxLength: 7 }), fc.boolean())
  .map(([parts, slash]) => {
    const pathname = `${REGISTRY_ROOT}${parts.map((segment) => `/${segment}`).join('')}${slash ? '/' : ''}`;
    // Read the path back as a router does: one trailing slash, then its segments.
    const rest = pathname.slice(REGISTRY_ROOT.length);
    const trailingSlash = rest.endsWith('/');
    const body = trailingSlash ? rest.slice(0, -1) : rest;
    return { pathname, trailingSlash, segments: body === '' ? [] : body.slice(1).split('/') };
  });
/** The URL parser resolves dot segments and vinext collapses repeated slashes before middleware matching. */
const normalizedRegistryPathArb = registryPathArb.filter(({ pathname }) => (
  !pathname.includes('//') && new URL(`https://daoyuan.example${pathname}`).pathname === pathname
));

describe('Workshop access route classification', () => {
  it('treats a Registry path as a public read exactly when it instantiates a registered read route, for GET and HEAD only', () => {
    fc.assert(
      fc.property(registryPathArb, fc.constantFrom(...METHODS), ({ segments, trailingSlash, pathname }, method) => {
        const read = READ_METHODS.has(method);
        const publicRead = PUBLIC_READ_TEMPLATES.some((template) => matchesTemplate(segments, template));
        const previewRead = PREVIEW_READ_TEMPLATES.some((template) => matchesTemplate(segments, template));
        const artifactRead = !trailingSlash && matchesTemplate(segments, ARTIFACT_TEMPLATE);
        const corsPreflight = method === 'OPTIONS' && pathname === `${REGISTRY_ROOT}/dymod-keys`;

        let expected: WorkshopAccessRouteClass = 'user';
        if (corsPreflight) expected = 'registry-cors-preflight';
        else if (read && publicRead) expected = 'registry-public-read';
        else if (read && previewRead) expected = 'registry-preview-consumer';
        else if (read && artifactRead) expected = 'registry-artifact-consumer';

        expect(classifyWorkshopAccessRequest(pathname, method)).toBe(expected);
      }),
      { numRuns: 300, seed: 20261218 },
    );
  });

  it('for every fixed Workshop route and every method, admits read-only classes only to GET and HEAD', () => {
    const fixedPaths = [
      '/workshop',
      '/workshop/',
      WORKSHOP_ACCESS_GATE_DENIED_PATH,
      WORKSHOP_HEALTHZ_PATH,
      `${WORKSHOP_READINESS_ROOT_PATH}/registry`,
      '/workshop/api/internal/maintenance/consumer-cache',
      `${WORKSHOP_OPERATOR_ROOT_PATH}/whoami`,
      WORKSHOP_AUTH_SESSION_PATH,
      `${REGISTRY_ROOT}/dymod-keys`,
      `${REGISTRY_ROOT}/packages`,
      `${REGISTRY_ROOT}/opening-directory`,
      `${REGISTRY_ROOT}/packages/p/releases/1.0.0/artifact`,
      `${REGISTRY_ROOT}/packages/p/releases/1.0.0/entries/e/preview`,
      REGISTRY_DISCOVERY_PATH_V1,
      WORKSHOP_OPENING_PRESETS_EMBED_PATH,
      '/workshop/embed/packages/p/releases/1.0.0/entries/e',
      '/workshop/authoring-guide.md',
      '/workshop/mvu-fields.md',
      '/workshop/sitemap.xml',
    ];
    for (const pathname of fixedPaths) {
      for (const method of METHODS) {
        const routeClass = classifyWorkshopAccessRequest(pathname, method);
        expect(routeClass, `${method} ${pathname}`).not.toBe('outside');
        if (!READ_METHODS.has(method)) {
          expect(READ_ONLY_CLASSES.has(routeClass), `${method} ${pathname} is ${routeClass}`).toBe(false);
        }
      }
    }
  });

  it('leaves every path that only shares the /workshop prefix outside the zone', () => {
    fc.assert(
      fc.property(
        fc.stringMatching(/^[A-Za-z0-9._~-][A-Za-z0-9._~/-]{0,20}$/u),
        fc.constantFrom(...METHODS),
        (suffix, method) => {
          for (const root of ['/workshop', WORKSHOP_HEALTHZ_PATH, WORKSHOP_OPERATOR_ROOT_PATH, REGISTRY_ROOT]) {
            const pathname = `${root}${suffix}`;
            if (pathname === REGISTRY_DISCOVERY_PATH_V1) continue;
            const routeClass = classifyWorkshopAccessRequest(pathname, method);
            if (root === '/workshop') {
              expect(routeClass, pathname).toBe('outside');
            } else {
              // Siblings inside /workshop fall back to the user gate, never to the root's machine or public class.
              expect(routeClass, pathname).toBe('user');
            }
          }
        },
      ),
      { numRuns: 200, seed: 20261219 },
    );
  });

  it('lets Proxy skip only public Registry reads, under both the Next and vinext matcher engines', () => {
    fc.assert(
      fc.property(normalizedRegistryPathArb, ({ pathname }) => {
        const routeClass = classifyWorkshopAccessRequest(pathname, 'GET');
        const skippedByVinext = !matchesMiddleware(pathname, [...proxyConfig.matcher]);
        const skippedByNext = !unstable_doesMiddlewareMatch({
          config: proxyConfig,
          url: `https://daoyuan.example${pathname}`,
        });
        if (skippedByVinext || skippedByNext) {
          expect(['registry-public-read', 'registry-preview-consumer'], pathname).toContain(routeClass);
        }
      }),
      { numRuns: 300, seed: 20261220 },
    );
  });

  it('opens exactly the published consumer pages to anonymous GET and HEAD, and sends every other page through the gate', async () => {
    const pageTemplates = ['', 'configurations', 'packages/:', 'packages/:/releases/:', 'publishers/:']
      .map((template) => (template === '' ? [] : template.split('/')));
    const pageSegmentArb = fc.oneof(
      fc.constantFrom('packages', 'releases', 'publishers', 'configurations', 'drafts', 'review', 'create', 'basic'),
      fc.stringMatching(/^[a-z0-9.@%_-]{1,8}$/u),
    );
    await fc.assert(
      fc.asyncProperty(
        fc.array(pageSegmentArb, { maxLength: 5 }),
        fc.boolean(),
        fc.constantFrom(...METHODS),
        async (segments, trailingSlash, method) => {
          const pathname = `/workshop${segments.map((segment) => `/${segment}`).join('')}${trailingSlash ? '/' : ''}`;
          fc.pre(new URL(`https://daoyuan.example${pathname}`).pathname === pathname);
          fc.pre(classifyWorkshopAccessRequest(pathname, method) === 'user');
          let reads = 0;
          const proxy = createWorkshopAccessProxy({
            readAccess: async () => {
              reads += 1;
              return { kind: 'denied' };
            },
            environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
          });

          const response = await proxy(new NextRequest(`https://daoyuan.example${pathname}`, { method }));

          const open = READ_METHODS.has(method) && pageTemplates.some((template) => matchesTemplate(segments, template));
          expect(reads, `${method} ${pathname}`).toBe(open ? 0 : 1);
          expect(response.headers.get('x-middleware-next'), `${method} ${pathname}`).toBe(open ? '1' : null);
        },
      ),
      { numRuns: 200, seed: 20261238 },
    );
  });
});
