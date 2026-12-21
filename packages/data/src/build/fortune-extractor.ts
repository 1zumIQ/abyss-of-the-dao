import { z } from 'zod';
import type { ConcreteVersionKey } from '@daoyuan/content/versioning';
import {
  FORTUNE_CATEGORIES,
  emptyFortuneCategoryCounts,
  type FortuneData,
  type FortuneRecord,
  type FortuneSourcePool,
} from '@daoyuan/content/fortune/domain';
import { decodeSourceRegexScripts, readSourceLiteral } from '@daoyuan/data/source-json';

const rawFortunePresetSchema = z.object({
  name: z.string().trim(),
  desc: z.string().trim(),
});

type RawFortunePreset = z.infer<typeof rawFortunePresetSchema>;

const PRIMARY_CREATION_SCRIPT = '开局创造人物2';
const FALLBACK_CREATION_SCRIPT = '开局创造角色';

export function extractFortunePresetsFromSource(source: unknown): FortuneRecord[] {
  const script = getCreationScript(source);
  const fortunes: FortuneRecord[] = [];

  const config = extractCompanionConfig(script);
  for (const category of FORTUNE_CATEGORIES) {
    const append = (preset: RawFortunePreset, spiritRoot?: string) => {
      fortunes.push({
        id: fortunes.length + 1,
        category: category.id,
        categoryLabel: category.label,
        sourcePool: category.sourcePool,
        name: preset.name,
        description: preset.desc,
        ...(spiritRoot === undefined ? {} : { spiritRoot }),
      });
    };
    if ('roots' in category) {
      if (!config) continue;
      const roots = config[category.roots];
      const bonuses = config[category.sourcePool];
      if (new Set(roots).size !== roots.length || Object.keys(bonuses).length !== roots.length
        || roots.some(root => !Object.hasOwn(bonuses, root))) {
        throw new Error(`Invalid root mapping in ${category.sourcePool}`);
      }
      for (const root of roots) append(bonuses[root]!, root);
    } else {
      for (const preset of extractPresetArray(script, category.sourcePool)) append(preset);
    }
  }

  return fortunes;
}

export function buildFortuneData(source: unknown, generatedAt: Date, version: ConcreteVersionKey): FortuneData {
  const fortunes = extractFortunePresetsFromSource(source);
  const byCategory = emptyFortuneCategoryCounts();

  for (const fortune of fortunes) {
    byCategory[fortune.category] += 1;
  }

  return {
    schemaVersion: 1,
    sourceVersion: version,
    generatedAt: generatedAt.toISOString(),
    stats: {
      fortuneCount: fortunes.length,
      byCategory,
    },
    categories: FORTUNE_CATEGORIES
      .map((category) => ({
        id: category.id,
        label: category.label,
        count: byCategory[category.id],
      }))
      .filter((category) => category.count > 0),
    fortunes,
  };
}

function getCreationScript(source: unknown): string {
  const scripts = decodeSourceRegexScripts(source);
  const script = scripts.find((item) => item.scriptName === PRIMARY_CREATION_SCRIPT)
    ?? scripts.find((item) => item.scriptName === FALLBACK_CREATION_SCRIPT);
  if (typeof script?.replaceString !== 'string') {
    throw new Error(`Missing ${PRIMARY_CREATION_SCRIPT} replaceString`);
  }

  return script.replaceString;
}

const companionPool = z.record(z.string(), rawFortunePresetSchema.extend({ remaining: z.literal(1) }));
const companionConfig = z.object({
  normalTiandao: z.array(z.string().min(1)).min(1),
  jiuqiTiandao: z.array(z.string().min(1)).min(1),
  tiandaoBonusFortunes: companionPool,
  jiuqiBonusFortunes: companionPool,
});

function extractCompanionConfig(script: string) {
  if (!/\b(?:tiandao|jiuqi)BonusFortunes\b/u.test(script)) return null;
  const config = extractLiteral(script, 'spiritRootConfig', '{');
  if (!config) throw new Error('Missing spiritRootConfig for companion fortunes');
  return companionConfig.parse(config);
}

function extractPresetArray(script: string, sourcePool: FortuneSourcePool): RawFortunePreset[] {
  const value = extractLiteral(script, sourcePool, '[');
  if (value === null) return [];
  if (!Array.isArray(value)) {
    throw new Error(`${sourcePool} must be an array`);
  }

  return value.map((item, index) => normalizePreset(item, `${sourcePool}[${index}]`));
}

function normalizePreset(value: unknown, label: string): RawFortunePreset {
  const result = rawFortunePresetSchema.safeParse(value);
  if (!result.success) {
    throw new Error(`${label} must contain string name and desc`);
  }

  return result.data;
}

function extractLiteral(script: string, variableName: string, open: '[' | '{') {
  const declaration = new RegExp(`(?:const|let|var)\\s+${escapeRegExp(variableName)}\\s*=\\s*${escapeRegExp(open)}`);
  const match = declaration.exec(script);
  if (!match) return null;

  const start = match.index + match[0].lastIndexOf(open);
  return readSourceLiteral(script, start);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
