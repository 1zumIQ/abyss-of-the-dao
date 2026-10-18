/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest';

import {
  loadDaoyuanToolingEnv,
  openAiCompatibleLlmClient,
} from './generate-term-summaries';

const providerEnabled = process.env.DAOYUAN_TEST_OPENAI_PROVIDER === '1';

if (providerEnabled) {
  loadDaoyuanToolingEnv();
}

const describeProvider = providerEnabled ? describe : describe.skip;

describeProvider('OpenAI-compatible term summary provider', () => {
  it('returns parseable JSON summaries for minimal character and lore samples', async () => {
    const client = openAiCompatibleLlmClient();

    await expect(client({
      version: 'v52',
      record: {
        id: 'character:苏灿灿',
        kind: 'character',
        title: '苏灿灿',
        terms: ['苏灿灿'],
        summary: '天命中二病少女',
        href: 'https://daoyuan.mayuworld.com/v52/characters/%E8%8B%8F%E7%81%BF%E7%81%BF',
        embedHref: 'https://daoyuan.mayuworld.com/embed/v52/characters/%E8%8B%8F%E7%81%BF%E7%81%BF',
      },
      existingSummary: '天命中二病少女',
      publicContext: {
        affiliation: '散修',
        gender: '女',
        world: '玄天界',
      },
      fullDetailSource: '苏灿灿，自称天命所归的中二病少女。',
      attempt: 0,
    })).resolves.toEqual(expect.objectContaining({
      summary: expect.any(String),
    }));

    await expect(client({
      version: 'v52',
      record: {
        id: 'lore:境界体系:10',
        kind: 'lore',
        title: '境界',
        terms: ['境界', '炼气期', '筑基期'],
        summary: '修士修为阶位体系，涵盖炼气至大乘等层级。',
        href: 'https://daoyuan.mayuworld.com/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
        embedHref: 'https://daoyuan.mayuworld.com/embed/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
        category: '境界体系',
      },
      existingSummary: '修士修为阶位体系，涵盖炼气至大乘等层级。',
      publicContext: {
        category: '境界体系',
        keys: ['炼气期', '筑基期'],
      },
      fullDetailSource: '本世界的力量体系遵循明确修炼序列，分为凡人九境与仙人五境，最终归于超脱。',
      attempt: 0,
    })).resolves.toEqual(expect.objectContaining({
      summary: expect.any(String),
    }));
  }, 60000);
});
