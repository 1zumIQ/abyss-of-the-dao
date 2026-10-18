import { z } from 'zod';

export const sourceBookEntrySchema = z.object({
  id: z.number().int().optional(),
  comment: z.string().optional(),
  enabled: z.boolean().optional(),
  keys: z.array(z.string()).optional(),
  content: z.string().optional(),
});

export type SourceBookEntry = z.infer<typeof sourceBookEntrySchema>;

export const sourceRegexScriptSchema = z.object({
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
