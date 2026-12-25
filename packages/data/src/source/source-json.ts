import { parseExpressionAt, type Expression, type SpreadElement } from 'acorn';
import * as z from 'zod';

const sourceBookEntrySchema = z.object({
  id: z.number().int().optional(),
  comment: z.string().optional(),
  enabled: z.boolean().optional(),
  keys: z.array(z.string()).optional(),
  content: z.string().optional(),
});

export type SourceBookEntry = z.infer<typeof sourceBookEntrySchema>;

const sourceRegexScriptSchema = z.object({
  scriptName: z.string().optional(),
  replaceString: z.string().optional(),
});

export type SourceRegexScript = z.infer<typeof sourceRegexScriptSchema>;

const sourceBookContainerSchema = z.object({
  data: z.object({
    character_book: z.object({
      entries: z.array(sourceBookEntrySchema),
    }),
  }),
});

const sourceRegexScriptContainerSchema = z.object({
  data: z.object({
    extensions: z.object({
      regex_scripts: z.array(sourceRegexScriptSchema),
    }),
  }),
});

export function decodeSourceBookEntries(source: unknown): SourceBookEntry[] {
  const result = sourceBookContainerSchema.safeParse(source);
  if (!result.success) {
    throw new Error('Missing or invalid data.character_book.entries', { cause: result.error });
  }
  return result.data.data.character_book.entries;
}

export function decodeSourceRegexScripts(source: unknown): SourceRegexScript[] {
  const result = sourceRegexScriptContainerSchema.safeParse(source);
  if (!result.success) {
    throw new Error('Missing or invalid data.extensions.regex_scripts', { cause: result.error });
  }
  return result.data.data.extensions.regex_scripts;
}

function literalValue(node: Expression | SpreadElement | null): unknown {
  if (node?.type === 'Literal' && (node.value === null || typeof node.value === 'string'
    || typeof node.value === 'number' || typeof node.value === 'boolean')) return node.value;
  if (node?.type === 'TemplateLiteral' && !node.expressions.length) return node.quasis[0]!.value.cooked;
  if (node?.type === 'ArrayExpression') return node.elements.map(literalValue);
  if (node?.type === 'ObjectExpression') {
    return Object.fromEntries(node.properties.map(property => {
      if (property.type !== 'Property' || property.kind !== 'init' || property.computed || property.method) {
        throw new Error('Source data contains a nonliteral property');
      }
      const key = property.key.type === 'Identifier' ? property.key.name
        : property.key.type === 'Literal' ? property.key.value : null;
      if (typeof key !== 'string') throw new Error('Source data requires literal string keys');
      return [key, literalValue(property.value)];
    }));
  }
  throw new Error('Source data must contain literal values');
}

/** Read one JavaScript initializer from card HTML without executing the card. */
export function readSourceLiteral(source: string, start: number): unknown {
  return literalValue(parseExpressionAt(source, start, { ecmaVersion: 'latest' }));
}
