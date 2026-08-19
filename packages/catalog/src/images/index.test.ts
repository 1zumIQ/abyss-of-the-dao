import { describe, expect, it } from 'vitest';

import {
  IMAGE_NAME_MAX_LENGTH,
  imageIndexSchemaV2,
  imageNameSchema,
} from './index';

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
    {
      label: 'invalid image metadata',
      input: {
        schemaVersion: 2,
        data: {
          entities: {
            林雪: {
              type: 'character',
              images: [{
                url: 'http://images.example/portrait.webp',
                theme: ' default',
                tags: ['winter', 'winter'],
              }],
            },
          },
        },
      },
    },
  ])('rejects $label', ({ input }) => {
    expect(imageIndexSchemaV2.safeParse(input).success).toBe(false);
  });
});
