import vm from 'node:vm';
import type { ConcreteVersionKey } from '@/modules/catalog/versioning';
import {
  FORTUNE_CATEGORIES,
  emptyFortuneCategoryCounts,
  type FortuneData,
  type FortuneRecord,
  type FortuneSourcePool,
} from '@/modules/catalog/fortune/domain';

type RegexScript = {
  scriptName?: unknown;
  replaceString?: unknown;
};

type VersionedSourceJson = {
  data?: {
    extensions?: {
      regex_scripts?: RegexScript[];
    };
  };
};

type RawFortunePreset = {
  name: string;
  desc: string;
};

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
  const scripts = (source as VersionedSourceJson).data?.extensions?.regex_scripts;
  if (!Array.isArray(scripts)) {
    throw new Error('Missing data.extensions.regex_scripts');
  }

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

  const value = vm.runInNewContext(`(${arrayLiteral})`, Object.create(null), {
    timeout: 1000,
  }) as unknown;

  if (!Array.isArray(value)) {
    throw new Error(`${sourcePool} must be an array`);
  }

  return value.map((item, index) => normalizePreset(item, `${sourcePool}[${index}]`));
}

function normalizePreset(value: unknown, label: string): RawFortunePreset {
  if (!value || typeof value !== 'object') {
    throw new Error(`${label} must be an object`);
  }

  const item = value as Partial<RawFortunePreset>;
  if (typeof item.name !== 'string' || typeof item.desc !== 'string') {
    throw new Error(`${label} must contain string name and desc`);
  }

  return {
    name: item.name.trim(),
    desc: item.desc.trim(),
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
