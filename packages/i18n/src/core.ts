import * as z from 'zod';

export const SUPPORTED_LOCALES = ['en', 'zh'] as const;
export const DEFAULT_LOCALE = 'en' as const;
export const localeSchema = z.enum(SUPPORTED_LOCALES);

export type Locale = z.infer<typeof localeSchema>;
export type MessageParameters = Readonly<Record<string, string | number>>;
export type LocalizedMessages<Key extends string = string> = Readonly<
  Record<Locale, Readonly<Record<Key, string>>>
>;
/** One message in every supported locale, small enough to cross a server/client boundary. */
export type LocalizedText = Readonly<Record<Locale, string>>;

export function parseLocale(value: unknown): Locale | null {
  const parsed = localeSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** A language tag can include a script or region. Route and cookie values stay exact. */
export function localeFromLanguageTag(tag: string | undefined): Locale | null {
  return parseLocale(tag?.split('-')[0]?.toLowerCase());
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

export function selectMessage<Key extends string>(
  messages: LocalizedMessages<Key>,
  key: Key,
  parameters?: MessageParameters,
): LocalizedText {
  return { en: interpolate(messages.en[key], parameters), zh: interpolate(messages.zh[key], parameters) };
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
  return interpolate(message, parameters);
}

/** Resolve machine diagnostics through UI copy, never through their English message. */
export function translateDiagnosticCode<Key extends string>(
  messages: LocalizedMessages<Key>,
  locale: Locale,
  code: string | null | undefined,
  fallbackKey: Key,
  parameters?: MessageParameters,
): string {
  const key = code != null && Object.hasOwn(messages.en, code) ? code as Key : fallbackKey;
  return translate(messages, locale, key, parameters);
}

export function localize(
  text: LocalizedText,
  locale: Locale,
  parameters?: MessageParameters,
): string {
  return interpolate(text[locale] ?? text.en, parameters);
}

const PLACEHOLDER = /\{(\w+)\}/u;

/** A message in reading order: its own words as strings, and the marked values it was given. */
export type MessageParts<Part extends object> = readonly (string | Part)[];

/**
 * Fill a translated message's placeholders with values that keep their identity, such as a name the page
 * draws as a link. `message` is the translation without parameters, so its placeholders still stand.
 */
export function messageParts<Part extends object>(
  message: string,
  parameters: Readonly<Record<string, string | number | Part | MessageParts<Part>>>,
): MessageParts<Part> {
  // A split on one capture group alternates the message's words with placeholder names.
  return message.split(PLACEHOLDER).flatMap((piece, index): MessageParts<Part> => {
    if (index % 2 === 0) return piece === '' ? [] : [piece];
    const value = Object.hasOwn(parameters, piece) ? parameters[piece]! : `{${piece}}`;
    if (typeof value === 'number') return [String(value)];
    return Array.isArray(value) ? value as MessageParts<Part> : [value as string | Part];
  });
}

function interpolate(message: string, parameters?: MessageParameters): string {
  return parameters ? messageParts<never>(message, parameters).join('') : message;
}
