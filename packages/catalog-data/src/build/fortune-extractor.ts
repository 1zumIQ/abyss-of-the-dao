import vm from 'node:vm';
import { z } from 'zod';
import type { ConcreteVersionKey } from '@daoyuan/catalog/versioning';
import {
  FORTUNE_CATEGORIES,
  emptyFortuneCategoryCounts,
  type FortuneData,
  type FortuneRecord,
  type FortuneSourcePool,
} from '@daoyuan/catalog/fortune/domain';
import { decodeSourceRegexScripts } from '@daoyuan/catalog-data/source-json';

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

  for (const category of FORTUNE_CATEGORIES) {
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

function extractPresetArray(script: string, sourcePool: FortuneSourcePool): RawFortunePreset[] {
  const arrayLiteral = extractArrayLiteral(script, sourcePool);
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

function extractArrayLiteral(script: string, variableName: string): string | null {
  const declaration = new RegExp(`(?:const|let|var)\\s+${escapeRegExp(variableName)}\\s*=\\s*\\[`);
  const match = declaration.exec(script);
  if (!match) return null;

  const start = match.index + match[0].lastIndexOf('[');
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

    if (char === '[') {
      depth += 1;
    } else if (char === ']') {
      depth -= 1;
      if (depth === 0) {
        return script.slice(start, index + 1);
      }
    }
  }

  throw new Error(`Unterminated array literal for ${variableName}`);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
