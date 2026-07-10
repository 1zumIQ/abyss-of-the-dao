import {
  GET,
  HEAD,
  OPTIONS,
  PUT,
} from './route';
import { POST as SINGLE_POST } from '../[name]/applause/route';
import { resetApplauseRuntimeForTests } from '../../../../../server/applause/runtime';

describe('applause route integration', () => {
  const originalEnvironment = process.env.VERCEL_ENV;

  beforeEach(() => {
    delete process.env.VERCEL_ENV;
    resetApplauseRuntimeForTests();
  });

  afterAll(() => {
    if (originalEnvironment === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = originalEnvironment;
    resetApplauseRuntimeForTests();
  });

  it('loads without runtime secrets and fails only the applause API closed', async () => {
    const response = await GET(new Request('https://example.test/api/v1/characters/applause'));
    expect(response.status).toBe(503);
    expect(response.headers.get('Retry-After')).toBe('60');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('keeps HEAD bodies empty on a fail-closed response', async () => {
    const response = await HEAD(new Request('https://example.test/api/v1/characters/applause', { method: 'HEAD' }));
    expect(response.status).toBe(503);
    expect(await response.text()).toBe('');
  });

  it('returns the exact application 405 contract for unsupported methods', async () => {
    const options = OPTIONS(new Request('https://example.test/api/v1/characters/applause', { method: 'OPTIONS' }));
    const put = PUT(new Request('https://example.test/api/v1/characters/applause', { method: 'PUT' }));
    const singlePost = SINGLE_POST(new Request('https://example.test/api/v1/characters/name/applause', { method: 'POST' }));
    expect(options.status).toBe(405);
    expect(put.headers.get('Allow')).toBe('GET, HEAD, POST');
    expect(singlePost.headers.get('Allow')).toBe('GET, HEAD');
  });
});

