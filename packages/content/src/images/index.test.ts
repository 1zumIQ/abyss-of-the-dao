import { describe, expect, it } from 'vitest';

import {
  imageIndexSchemaV2,
  imageNameSchema,
  MANAGED_IMAGE_OG_MAX_HEIGHT,
  MANAGED_IMAGE_OG_PROFILE_KEY,
  managedImageOgSize,
} from './index';
import { IMAGE_NAME_MAX_LENGTH } from './limits';

const validIndex = {
  schemaVersion: 2,
  data: {
    entities: {
      林雪: {
        type: 'character',
        images: [{
          url: 'https://images.example/portrait.webp',
          theme: 'default',
          tags: [],
        }, {
          url: 'https://images.example/winter.webp',
          theme: 'winter',
          tags: ['winter', 'snow'],
          comment: 'Winter portrait',
        }],
      },
      云海宗: {
        type: 'sect',
        images: [{
          url: 'https://images.example/sect.webp',
          theme: 'default',
          tags: ['landscape'],
        }],
      },
    },
  },
} as const;

describe('ImageIndex v2 contract', () => {
  it('accepts the complete upstream traversal shape', () => {
    expect(imageIndexSchemaV2.parse(validIndex)).toEqual(validIndex);
  });

  it('keeps names open within the upstream bounds', () => {
    expect(imageNameSchema.safeParse(
      '名'.repeat(IMAGE_NAME_MAX_LENGTH),
    ).success).toBe(true);
    expect(imageNameSchema.safeParse(
      '名'.repeat(IMAGE_NAME_MAX_LENGTH + 1),
    ).success).toBe(false);
    expect(imageNameSchema.safeParse('e\u0301').success).toBe(true);
    expect(imageNameSchema.safeParse('名称\r别名').success).toBe(true);
  });

  it('preserves every own entity key used by the upstream SDK', () => {
    const index = JSON.parse(JSON.stringify({
      ...validIndex,
      data: {
        entities: Object.fromEntries([
          ['normal', validIndex.data.entities.林雪],
          ['__proto__', validIndex.data.entities.云海宗],
          ['constructor', validIndex.data.entities.林雪],
          ['toString', validIndex.data.entities.云海宗],
        ]),
      },
    })) as unknown;

    const parsed = imageIndexSchemaV2.parse(index);
    expect(Object.keys(parsed.data.entities)).toEqual([
      'normal',
      '__proto__',
      'constructor',
      'toString',
    ]);
    expect(Object.hasOwn(parsed.data.entities, '__proto__')).toBe(true);
    expect(parsed.data.entities.__proto__?.type).toBe('sect');
  });

  it.each([
    {
      label: 'missing schema version',
      input: { data: validIndex.data },
    },
    {
      label: 'empty index',
      input: { schemaVersion: 2, data: { entities: {} } },
    },
    {
      label: 'empty image collection',
      input: {
        schemaVersion: 2,
        data: {
          entities: {
            林雪: { type: 'character', images: [] },
          },
        },
      },
    },
  ])('rejects $label', ({ input }) => {
    expect(imageIndexSchemaV2.safeParse(input).success).toBe(false);
  });

  it.each([
    ['insecure URL', { url: 'http://images.example/portrait.webp' }],
    ['untrimmed theme', { theme: ' default' }],
    ['duplicate tags', { tags: ['winter', 'winter'] }],
  ] as const)('rejects image metadata with %s', (_label, invalidField) => {
    const input = {
      ...validIndex,
      data: {
        entities: {
          林雪: {
            type: 'character',
            images: [{ ...validIndex.data.entities.林雪.images[0], ...invalidField }],
          },
        },
      },
    };

    expect(imageIndexSchemaV2.safeParse(input).success).toBe(false);
  });
});

describe('managedImageOgSize', () => {
  it.each([
    [{ width: 1122, height: 1402 }, { width: 512, height: 640 }],
    [{ width: 200, height: 100 }, { width: 512, height: 256 }],
    [{ width: 4096, height: 1 }, { width: 512, height: 1 }],
    [{ width: 10, height: 4096 }, { width: 512, height: MANAGED_IMAGE_OG_MAX_HEIGHT }],
  ])('gives %o the OG size %o', (source, expected) => {
    expect(managedImageOgSize(source)).toEqual(expected);
  });

  it('names the profile after its data', () => {
    expect(MANAGED_IMAGE_OG_PROFILE_KEY).toBe('og-512w-q88');
  });
});
