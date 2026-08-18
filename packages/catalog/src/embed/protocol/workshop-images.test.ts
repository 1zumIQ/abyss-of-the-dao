import { describe, expect, it } from 'vitest';

import { workshopImageIndexSchemaV2 } from './workshop-images';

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
          theme: 'variant_018f0f24-7b6c-7a11-8bc4-121212121212',
          tags: ['winter'],
          comment: 'Winter portrait',
        }],
      },
    },
  },
} as const;

describe('Workshop public image index contract', () => {
  it('accepts the upstream schema-v2 traversal shape', () => {
    expect(workshopImageIndexSchemaV2.parse(validIndex)).toEqual(validIndex);
  });

  it('rejects states the upstream SDK cannot represent', () => {
    expect(workshopImageIndexSchemaV2.safeParse({
      schemaVersion: 2,
      data: { entities: {} },
    }).success).toBe(false);
    expect(workshopImageIndexSchemaV2.safeParse({
      ...validIndex,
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
    }).success).toBe(false);
  });
});
