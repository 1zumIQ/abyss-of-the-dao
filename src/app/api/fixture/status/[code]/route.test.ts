import { GET } from './route';

describe('fixture hard status route', () => {
  it('returns 403 and 503 hard failures for fixture modal targets', async () => {
    for (const status of [403, 503] as const) {
      const response = await GET(new Request(`https://dao.example.com/api/fixture/status/${status}`), {
        params: Promise.resolve({ code: String(status) }),
      });

      expect(response.status).toBe(status);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('content-type')).toContain('text/plain');
      expect(await response.text()).toContain(String(status));
    }
  });

  it('rejects unsupported status codes', async () => {
    const response = await GET(new Request('https://dao.example.com/api/fixture/status/418'), {
      params: Promise.resolve({ code: '418' }),
    });

    expect(response.status).toBe(404);
  });
});
