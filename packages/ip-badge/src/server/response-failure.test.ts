import { expect, it, vi } from 'vitest';

vi.mock('badge-maker', () => ({
  makeBadge: () => {
    throw new TypeError('Badge renderer rejected the input');
  },
}));

import { createIpBadgeResponse } from './response';

it('records a rendering exception with its Ray ID and keeps the request failed', () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const request = new Request('https://check-ip.mayuworld.com/', {
    headers: { 'cf-ray': '0123456789abcdef-NRT', 'cf-connecting-ip': '203.0.113.7', 'cf-ipcountry': 'SG' },
  });

  expect(() => createIpBadgeResponse(request)).toThrow('Badge renderer rejected the input');
  expect(errors).toHaveBeenCalledOnce();
  expect(JSON.parse(String(errors.mock.calls[0]![0]))).toMatchObject({
    event: 'check_ip_request_failure',
    app: 'check-ip',
    failureId: expect.stringMatching(/^[0-9a-f-]{36}$/u),
    operation: 'render_badge',
    rayId: '0123456789abcdef-NRT',
    errorType: 'TypeError',
    exception: { name: 'TypeError', message: 'Badge renderer rejected the input', stack: expect.any(String) },
  });
  errors.mockRestore();
});
