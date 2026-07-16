import {
  GET as WRITE_GET,
  HEAD as WRITE_HEAD,
  OPTIONS as WRITE_OPTIONS,
  PUT as WRITE_PUT,
} from './route';
import {
  GET as RANKINGS_GET,
  HEAD as RANKINGS_HEAD,
  POST as RANKINGS_POST,
} from './rankings/route';
import {
  GET as WEEKLY_GET,
  POST as WEEKLY_POST,
} from './rankings/weekly/route';
import {
  GET as QUOTA_GET,
  HEAD as QUOTA_HEAD,
  POST as QUOTA_POST,
} from './quota/route';
import { resetApplauseRuntimeForTests } from '@/modules/catalog/applause/server';

describe('applause route integration', () => {
  const originalEnvironment = process.env.VERCEL_ENV;
  let consoleErrorSpy: jest.SpiedFunction<typeof console.error>;

  beforeEach(() => {
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    delete process.env.VERCEL_ENV;
    resetApplauseRuntimeForTests();
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  afterAll(() => {
    if (originalEnvironment === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = originalEnvironment;
    resetApplauseRuntimeForTests();
  });

  it('loads rankings without runtime secrets and fails only the applause API closed', async () => {
    for (const [handler, url] of [
      [RANKINGS_GET, 'https://example.test/api/v1/characters/applause/rankings'],
      [WEEKLY_GET, 'https://example.test/api/v1/characters/applause/rankings/weekly'],
      [QUOTA_GET, 'https://example.test/api/v1/characters/applause/quota'],
    ] as const) {
      const response = await handler(new Request(url));
      expect(response.status).toBe(503);
      expect(response.headers.get('Retry-After')).toBe('60');
      expect(response.headers.get('Cache-Control')).toBe('no-store');
    }
    expect(consoleErrorSpy.mock.calls.map(([message]) => JSON.parse(String(message)))).toEqual([
      expect.objectContaining({ route: 'rankings', method: 'GET', stage: 'config' }),
      expect.objectContaining({ route: 'weekly-rankings', method: 'GET', stage: 'config' }),
      expect.objectContaining({ route: 'quota', method: 'GET', stage: 'config' }),
    ]);
  });

  it('keeps HEAD bodies empty on a fail-closed response', async () => {
    const response = await RANKINGS_HEAD(new Request(
      'https://example.test/api/v1/characters/applause/rankings',
      { method: 'HEAD' },
    ));
    expect(response.status).toBe(503);
    expect(await response.text()).toBe('');
    const quota = await QUOTA_HEAD(new Request(
      'https://example.test/api/v1/characters/applause/quota',
      { method: 'HEAD' },
    ));
    expect(quota.status).toBe(503);
    expect(await quota.text()).toBe('');
    expect(consoleErrorSpy.mock.calls.map(([message]) => JSON.parse(String(message)))).toEqual([
      expect.objectContaining({ route: 'rankings', method: 'HEAD', stage: 'config' }),
      expect.objectContaining({ route: 'quota', method: 'HEAD', stage: 'config' }),
    ]);
  });

  it('returns the exact application 405 contract for unsupported methods', async () => {
    const writeGet = WRITE_GET(new Request('https://example.test/api/v1/characters/applause'));
    const writeHead = WRITE_HEAD(new Request(
      'https://example.test/api/v1/characters/applause',
      { method: 'HEAD' },
    ));
    const writeOptions = WRITE_OPTIONS(new Request(
      'https://example.test/api/v1/characters/applause',
      { method: 'OPTIONS' },
    ));
    const writePut = WRITE_PUT(new Request(
      'https://example.test/api/v1/characters/applause',
      { method: 'PUT' },
    ));
    const rankingsPost = RANKINGS_POST(new Request(
      'https://example.test/api/v1/characters/applause/rankings',
      { method: 'POST' },
    ));
    const weeklyPost = WEEKLY_POST(new Request(
      'https://example.test/api/v1/characters/applause/rankings/weekly',
      { method: 'POST' },
    ));
    const quotaPost = QUOTA_POST(new Request(
      'https://example.test/api/v1/characters/applause/quota',
      { method: 'POST' },
    ));

    for (const response of [writeGet, writeHead, writeOptions, writePut]) {
      expect(response.status).toBe(405);
      expect(response.headers.get('Allow')).toBe('POST');
      expect(response.headers.get('Cache-Control')).toBe('no-store');
    }
    expect(await writeHead.text()).toBe('');
    for (const response of [rankingsPost, weeklyPost, quotaPost]) {
      expect(response.status).toBe(405);
      expect(response.headers.get('Allow')).toBe('GET, HEAD');
      expect(response.headers.get('Cache-Control')).toBe('no-store');
    }
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });
});
