import { stubEnv, unstubAllEnvs } from '#test/helpers';
import {
  SHARE_FRAGMENT_MAX_LENGTH,
  SHARE_MESSAGE_MAX_LENGTH,
  createShareId,
  parseStoredSharePayload,
} from './share-store';

describe('stored share payload parsing', () => {
  it('rejects incomplete and invalid stored payloads', () => {
    const basePayload = {
      schemaVersion: 1,
      name: '林若悠',
      createdAt: '2026-06-08T00:00:00.000Z',
    };

    expect(parseStoredSharePayload({ ...basePayload, createdAt: undefined })).toBeNull();
    expect(parseStoredSharePayload({ ...basePayload, name: '   ' })).toBeNull();
    expect(parseStoredSharePayload({ ...basePayload, version: 'latest' })).toBeNull();
  });

  it('returns a canonical bounded payload', () => {
    const payload = parseStoredSharePayload({
      schemaVersion: 1,
      name: '  林若悠  ',
      version: 'V51',
      rev: '2',
      portrait: 'FEMALE',
      message: `  ${'问'.repeat(SHARE_MESSAGE_MAX_LENGTH + 20)}  `,
      fragment: `  ${'设'.repeat(SHARE_FRAGMENT_MAX_LENGTH + 20)}  `,
      createdAt: '2026-06-08T00:00:00.000Z',
    });

    expect(payload).toEqual({
      schemaVersion: 1,
      name: '林若悠',
      version: 'v51',
      rev: 2,
      portrait: 'female',
      message: '问'.repeat(SHARE_MESSAGE_MAX_LENGTH),
      fragment: '设'.repeat(SHARE_FRAGMENT_MAX_LENGTH),
      createdAt: '2026-06-08T00:00:00.000Z',
    });
  });

  it('ignores unsupported portrait hints without rejecting the stored share', () => {
    expect(
      parseStoredSharePayload({
        schemaVersion: 1,
        name: '韩立',
        version: 'v52',
        portrait: 'dragon',
        createdAt: '2026-06-08T00:00:00.000Z',
      }),
    ).toEqual({
      schemaVersion: 1,
      name: '韩立',
      version: 'v52',
      createdAt: '2026-06-08T00:00:00.000Z',
    });
  });
});

describe('share id generation', () => {
  afterEach(() => {
    unstubAllEnvs();
  });

  it('returns a URL-safe id without requiring Redis environment variables', () => {
    stubEnv('UPSTASH_REDIS_REST_URL', '');
    stubEnv('UPSTASH_REDIS_REST_TOKEN', '');

    const id = createShareId();

    expect(id).toMatch(/^[A-Za-z0-9_-]{12}$/);
  });
});
