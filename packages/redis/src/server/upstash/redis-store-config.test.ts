/**
 * @vitest-environment node
 */

import { describe, expect, it, vi } from 'vitest';
vi.mock('@upstash/redis', () => ({
  Redis: vi.fn(),
}));

import { Redis } from '@upstash/redis';
import { createUpstashRedisStore } from './redis-store';

const MockedRedis = vi.mocked(Redis);

describe('createUpstashRedisStore transport config', () => {
  it('preserves provider defaults when no policy overrides are supplied', () => {
    createUpstashRedisStore({
      url: 'https://example.upstash.io',
      token: 'token',
      failurePhasePrefix: 'test.redis',
    });

    expect(MockedRedis).toHaveBeenCalledWith({
      url: 'https://example.upstash.io',
      token: 'token',
    });
  });

  it('passes explicit retry, deadline, auto-pipelining, and telemetry policy', () => {
    createUpstashRedisStore({
      url: 'https://example.upstash.io',
      token: 'token',
      failurePhasePrefix: 'test.redis',
      operationDeadlineMs: 2_000,
      retry: { retries: 0 },
      enableAutoPipelining: false,
      enableTelemetry: false,
    });

    expect(MockedRedis).toHaveBeenCalledWith({
      url: 'https://example.upstash.io',
      token: 'token',
      retry: { retries: 0 },
      signal: expect.any(Function),
      enableAutoPipelining: false,
      enableTelemetry: false,
    });
  });
});
