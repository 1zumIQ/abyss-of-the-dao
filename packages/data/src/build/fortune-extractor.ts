import vm from 'node:vm';
import ts from 'typescript';
import { z } from 'zod';
import type { ConcreteVersionKey } from '@daoyuan/content/versioning';
import {
  FORTUNE_CATEGORIES,
  emptyFortuneCategoryCounts,
  type FortuneData,
  type FortuneRecord,
  type FortuneSourcePool,
} from '@daoyuan/content/fortune/domain';
import { decodeSourceRegexScripts } from '@daoyuan/data/source-json';

const rawFortunePresetSchema = z.object({
  name: z.string(),
  desc: z.string(),
});

type RawFortunePreset = z.infer<typeof rawFortunePresetSchema>;

const PRIMARY_CREATION_SCRIPT = '开局创造人物2';
const FALLBACK_CREATION_SCRIPT = '开局创造角色';

export function extractFortunePresetsFromSource(source: unknown): FortuneRecord[] {
  const script = getCreationScript(source);
  const fortunes: FortuneRecord[] = [];

  const config = extractCompanionConfig(script);
  for (const category of FORTUNE_CATEGORIES) {
    if ('roots' in category) {
      if (!config) continue;
      const roots = config[category.roots];
      const bonuses = config[category.sourcePool];
      if (new Set(roots).size !== roots.length || Object.keys(bonuses).length !== roots.length) {
        throw new Error(`Invalid root mapping in ${category.sourcePool}`);
      }
      for (const spiritRoot of roots) {
        const preset = normalizePreset(bonuses[spiritRoot], `${category.sourcePool}[${spiritRoot}]`);
        fortunes.push({
          id: fortunes.length + 1,
          category: category.id,
          categoryLabel: category.label,
          sourcePool: category.sourcePool,
          name: preset.name,
          description: preset.desc,
          spiritRoot,
        });
      }
      continue;
    }
    const presets = extractPresetArray(script, category.sourcePool);
    for (const preset of presets) {
      fortunes.push({
        id: fortunes.length + 1,
        category: category.id,
        categoryLabel: category.label,
        sourcePool: category.sourcePool,
        name: preset.name,
        description: preset.desc,
      });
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
  const literal = extractLiteral(script, 'spiritRootConfig', '{', '}');
  if (!literal) throw new Error('Missing spiritRootConfig for companion fortunes');
  // Parse the card literal without executing it. Its property names may be unquoted.
  const errors: ts.Diagnostic[] = [];
  const config: unknown = ts.convertToObject(ts.parseJsonText('spiritRootConfig.json', literal), errors);
  if (errors.some(({ code }) => code !== 1327)) throw new Error('Invalid spiritRootConfig literal');
  return companionConfig.parse(config);
}

function extractPresetArray(script: string, sourcePool: FortuneSourcePool): RawFortunePreset[] {
  const arrayLiteral = extractLiteral(script, sourcePool, '[', ']');
  if (!arrayLiteral) return [];

  const sandbox = Object.create(null) as Record<string, unknown>;
  const value = vm.runInNewContext(`(${arrayLiteral})`, sandbox, {
    timeout: 1000,
  }) as unknown;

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

  return {
    name: result.data.name.trim(),
    desc: result.data.desc.trim(),
  };
}

function extractLiteral(script: string, variableName: string, open: string, close: string): string | null {
  const declaration = new RegExp(`(?:const|let|var)\\s+${escapeRegExp(variableName)}\\s*=\\s*${escapeRegExp(open)}`);
  const match = declaration.exec(script);
  if (!match) return null;

  const start = match.index + match[0].lastIndexOf(open);
  let depth = 0;
  let quote: '"' | "'" | '`' | null = null;
  let escaped = false;

  for (let index = start; index < script.length; index += 1) {
    const char = script[index];

    if (quote) {
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === quote) {
        quote = null;
      }
      continue;
    }

    if (char === '"' || char === "'" || char === '`') {
      quote = char;
      continue;
    }

    if (char === open) {
      depth += 1;
    } else if (char === close) {
      depth -= 1;
      if (depth === 0) {
        return script.slice(start, index + 1);
      }
    }
  }

  throw new Error(`Unterminated literal for ${variableName}`);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
