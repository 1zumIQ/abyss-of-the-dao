import { z } from 'zod';

export const SUPPORTED_LOCALES = ['en', 'zh'] as const;
export const DEFAULT_LOCALE = 'en' as const;
export const localeSchema = z.enum(SUPPORTED_LOCALES);

export type Locale = z.infer<typeof localeSchema>;
export type MessageParameters = Readonly<Record<string, string | number>>;
export type LocalizedMessages<Key extends string = string> = Readonly<
  Record<Locale, Readonly<Record<Key, string>>>
>;

export function parseLocale(value: unknown): Locale | null {
  const parsed = localeSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** English owns the message keys; each supported translation supplies all of them. */
export function defineMessages<const English extends Readonly<Record<string, string>>>(
  messages: Readonly<{
    en: English;
    zh: Readonly<Record<keyof English, string>>;
  }>,
): LocalizedMessages<keyof English & string> {
  return messages;
}

export function translate<Key extends string>(
  messages: LocalizedMessages<Key>,
  locale: Locale,
  key: Key,
  parameters?: MessageParameters,
): string {
  const message = messages[locale][key] ?? messages.en[key];
  if (typeof message !== 'string') {
    throw new Error(`Missing translation: ${key}`);
  }
  if (!parameters) return message;
  return message.replace(/\{([\w]+)\}/gu, (placeholder: string, name: string) => (
    Object.prototype.hasOwnProperty.call(parameters, name)
      ? String(parameters[name])
      : placeholder
  ));
}
