'use client';

import { createEnvelopeSchema, createVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import {
  APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD,
  APPLAUSE_CHARACTER_QUOTA_POLICY,
  APPLAUSE_DAILY_QUOTA_MAX_RESET_SECONDS,
  APPLAUSE_DAILY_QUOTA_THRESHOLD,
  APPLAUSE_QUOTA_POLICY,
} from '@daoyuan/catalog/applause/domain/contracts';
import {
  getApplausePeriodEndMs,
  getBeijingPeriods,
} from '@daoyuan/catalog/applause/domain/periods';
import { getActiveApplauseCharacterById } from '@daoyuan/catalog/applause/domain/registry';

export const APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION = 4 as const;
export const APPLAUSE_QUOTA_STORAGE_KEY = 'daoyuan:applause-quota';
export const APPLAUSE_QUOTA_CHANNEL_NAME = 'daoyuan:applause-quota';
export const APPLAUSE_QUOTA_LEGACY_STORAGE_KEYS = [
  'daoyuan:applause-quota:v3',
  'daoyuan:applause-quota:v2',
] as const;

export type ApplauseQuotaState =
  | 'unknown'
  | 'provisional'
  | 'authoritative'
  | 'stale'
  | 'exhausted';

export type ApplauseQuotaValue = {
  policy: typeof APPLAUSE_QUOTA_POLICY;
  dayId: string;
  remaining: number;
  resetAtEpochMs: number;
};

export type ApplauseQuotaAuthority = ApplauseQuotaValue & {
  resetDeadlineMono: number;
  /** HTTP Date from the server response, used to reject older local authority. */
  authorityAtEpochMs?: number;
};

export type ApplauseCharacterQuotaValue = {
  policy: typeof APPLAUSE_CHARACTER_QUOTA_POLICY;
  characterId: number;
  dayId: string;
  remaining: number;
  resetAtEpochMs: number;
};

export type ApplauseCharacterQuotaAuthority = ApplauseCharacterQuotaValue & {
  resetDeadlineMono: number;
  authorityAtEpochMs?: number;
};

export type ApplauseQuotaAuthorities = {
  account: ApplauseQuotaAuthority;
  characters: ApplauseCharacterQuotaAuthority[];
};

export type ApplauseQuotaBroadcastMessage =
  | ApplauseQuotaValue
  | ApplauseCharacterQuotaValue;

export type ApplauseQuotaRequestRecord = {
  dayId: string;
  resetAtEpochMs: number;
  hasLocalAuthority: boolean;
};

export type ApplauseQuotaSessionRecord = {
  sessionKey: string;
  request: ApplauseQuotaRequestRecord;
  localSnapshot?: ApplauseQuotaValue;
  characters: Array<{
    characterId: number;
    request: ApplauseQuotaRequestRecord;
    localSnapshot?: ApplauseCharacterQuotaValue;
  }>;
};

export type ApplauseQuotaDimensionSnapshot = {
  state: ApplauseQuotaState;
  limit: number;
  remaining: number;
  baseRemaining?: number;
  pending: number;
  inFlight: number;
  dayId?: string;
  resetAtEpochMs?: number;
  hasLocalAuthority: boolean;
};

export type ApplauseQuotaSnapshot = ApplauseQuotaDimensionSnapshot & {
  limit: typeof APPLAUSE_DAILY_QUOTA_THRESHOLD;
  character?: ApplauseQuotaDimensionSnapshot & {
    characterId: number;
    limit: typeof APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD;
  };
  effectiveRemaining: number;
  limitingDimension: 'account' | 'character';
};

function isDayId(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const end = getApplausePeriodEndMs('day', value);
  return end !== null;
}

function isAccountRemaining(value: unknown): value is number {
  return Number.isSafeInteger(value)
    && (value as number) >= 0
    && (value as number) <= APPLAUSE_DAILY_QUOTA_THRESHOLD;
}

function isCharacterRemaining(value: unknown): value is number {
  return Number.isSafeInteger(value)
    && (value as number) >= 0
    && (value as number) <= APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD;
}

function parseHttpDate(value: string | null): number | null {
  if (!value || value !== value.trim()) return null;
  if (!/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(value)) {
    return null;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toUTCString() === value ? parsed : null;
}

type StructuredItem = {
  value: string;
  params: Map<string, string>;
};

type ParsedBareItem = {
  raw: string;
  nextCursor: number;
};

function splitStructuredList(value: string): string[] | null {
  const items: string[] = [];
  let start = 0;
  let quoted = false;
  let escaped = false;
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    const code = character.charCodeAt(0);
    if (code < 0x20 || code > 0x7e) return null;
    if (quoted) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') quoted = false;
      continue;
    }
    if (character === '"') quoted = true;
    else if (character === ',') {
      items.push(value.slice(start, index).trim());
      start = index + 1;
    }
  }
  if (quoted || escaped) return null;
  items.push(value.slice(start).trim());
  return items.length > 0 && items.every(Boolean) ? items : null;
}

function parseQuotedBareItem(value: string, start: number): ParsedBareItem | null {
  let cursor = start + 1;
  while (cursor < value.length) {
    const character = value[cursor];
    if (character === '"') {
      return { raw: value.slice(start, cursor + 1), nextCursor: cursor + 1 };
    }
    if (character === '\\') {
      const escaped = value[cursor + 1];
      if (escaped !== '"' && escaped !== '\\') return null;
      cursor += 2;
      continue;
    }
    const code = character.charCodeAt(0);
    if (code < 0x20 || code > 0x7e) return null;
    cursor += 1;
  }
  return null;
}

function parseStructuredBareItem(value: string, start: number): ParsedBareItem | null {
  if (value[start] === '"') return parseQuotedBareItem(value, start);
  let cursor = start;
  while (cursor < value.length && value[cursor] !== ';') cursor += 1;
  const raw = value.slice(start, cursor);
  if (!raw) return null;
  const valid = /^-?\d{1,15}$/.test(raw)
    || /^-?\d{1,12}\.\d{1,3}$/.test(raw)
    || /^(?:\?0|\?1)$/.test(raw)
    || /^:(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?:$/.test(raw)
    || /^(?:[A-Za-z*])[!#$%&'*+\-.^_`|~:/A-Za-z0-9]*$/.test(raw);
  return valid ? { raw, nextCursor: cursor } : null;
}

function parseStructuredItem(value: string): StructuredItem | null {
  if (!value.startsWith('"')) return null;
  let cursor = 1;
  let itemValue = '';
  let closed = false;
  while (cursor < value.length) {
    const character = value[cursor];
    if (character === '"') {
      closed = true;
      cursor += 1;
      break;
    }
    if (character === '\\') {
      const escaped = value[cursor + 1];
      if (escaped !== '"' && escaped !== '\\') return null;
      itemValue += escaped;
      cursor += 2;
      continue;
    }
    const code = character.charCodeAt(0);
    if (code < 0x20 || code > 0x7e) return null;
    itemValue += character;
    cursor += 1;
  }
  if (!closed) return null;

  const params = new Map<string, string>();
  while (cursor < value.length) {
    if (value[cursor] !== ';') return null;
    cursor += 1;
    const keyStart = cursor;
    while (cursor < value.length && /[a-z0-9_.*-]/.test(value[cursor])) cursor += 1;
    const key = value.slice(keyStart, cursor);
    if (!/^[a-z*][a-z0-9_.*-]*$/.test(key) || params.has(key)) {
      return null;
    }
    if (value[cursor] !== '=') {
      params.set(key, '?1');
      continue;
    }
    cursor += 1;
    const parameter = parseStructuredBareItem(value, cursor);
    if (!parameter) return null;
    params.set(key, parameter.raw);
    cursor = parameter.nextCursor;
  }
  return { value: itemValue, params };
}

type ParsedRateLimits = {
  account: { remaining: number; resetSeconds: number };
  characters: Array<{ characterId: number; remaining: number; resetSeconds: number }>;
};

function parseUnsignedInteger(value: string | undefined): number | null {
  if (!value || !/^\d+$/u.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function parseRateLimit(value: string | null): ParsedRateLimits | null {
  if (!value) return null;
  const rawItems = splitStructuredList(value);
  if (!rawItems) return null;
  let account: ParsedRateLimits['account'] | undefined;
  const characters: ParsedRateLimits['characters'] = [];
  const characterIds = new Set<number>();
  for (const raw of rawItems) {
    const item = parseStructuredItem(raw);
    if (!item) return null;
    if (item.value === APPLAUSE_QUOTA_POLICY) {
      if (account || item.params.size !== 2) return null;
      const remaining = parseUnsignedInteger(item.params.get('r'));
      const resetSeconds = parseUnsignedInteger(item.params.get('t'));
      if (
        remaining === null
        || resetSeconds === null
        || !isAccountRemaining(remaining)
        || resetSeconds < 1
        || resetSeconds > APPLAUSE_DAILY_QUOTA_MAX_RESET_SECONDS
      ) return null;
      account = { remaining, resetSeconds };
      continue;
    }
    if (item.value !== APPLAUSE_CHARACTER_QUOTA_POLICY) continue;
    if (item.params.size !== 3) return null;
    const characterId = parseUnsignedInteger(item.params.get('id'));
    const remaining = parseUnsignedInteger(item.params.get('r'));
    const resetSeconds = parseUnsignedInteger(item.params.get('t'));
    if (
      characterId === null
      || characterId <= 0
      || !getActiveApplauseCharacterById(characterId)
      || characterIds.has(characterId)
      || remaining === null
      || !isCharacterRemaining(remaining)
      || resetSeconds === null
      || resetSeconds < 1
      || resetSeconds > APPLAUSE_DAILY_QUOTA_MAX_RESET_SECONDS
    ) return null;
    characterIds.add(characterId);
    characters.push({ characterId, remaining, resetSeconds });
  }
  return account ? { account, characters } : null;
}

export function parseApplauseQuotaAuthorities(
  headers: Headers,
  receivedAtMono: number,
): ApplauseQuotaAuthorities | null {
  if (!Number.isFinite(receivedAtMono)) return null;
  const serverDateEpochMs = parseHttpDate(headers.get('Date'));
  const rateLimit = parseRateLimit(headers.get('RateLimit'));
  if (serverDateEpochMs === null || !rateLimit) return null;

  const dayId = getBeijingPeriods(new Date(serverDateEpochMs)).day;
  const expectedResetAt = getApplausePeriodEndMs('day', dayId);
  if (expectedResetAt === null) return null;
  const advertisedResetAt = serverDateEpochMs + rateLimit.account.resetSeconds * 1000;
  if (Math.abs(advertisedResetAt - expectedResetAt) > 1000) return null;
  const resetDeadlineMono = receivedAtMono + Math.max(0, expectedResetAt - serverDateEpochMs);
  const characters = rateLimit.characters.map((character) => {
    const characterResetAt = serverDateEpochMs + character.resetSeconds * 1000;
    if (Math.abs(characterResetAt - expectedResetAt) > 1000) return null;
    return {
      policy: APPLAUSE_CHARACTER_QUOTA_POLICY,
      characterId: character.characterId,
      dayId,
      remaining: character.remaining,
      resetAtEpochMs: expectedResetAt,
      resetDeadlineMono,
      authorityAtEpochMs: serverDateEpochMs,
    } satisfies ApplauseCharacterQuotaAuthority;
  });
  if (characters.some((character) => character === null)) return null;
  return {
    account: {
      policy: APPLAUSE_QUOTA_POLICY,
      dayId,
      remaining: rateLimit.account.remaining,
      resetAtEpochMs: expectedResetAt,
      resetDeadlineMono,
      authorityAtEpochMs: serverDateEpochMs,
    },
    characters: characters as ApplauseCharacterQuotaAuthority[],
  };
}

export function parseApplauseQuotaHeaders(
  headers: Headers,
  receivedAtMono: number,
): ApplauseQuotaAuthority | null {
  return parseApplauseQuotaAuthorities(headers, receivedAtMono)?.account ?? null;
}

export function getClientBeijingDayWindow(wallNowMs: number): {
  dayId: string;
  resetAtEpochMs: number;
} | null {
  if (!Number.isFinite(wallNowMs)) return null;
  const dayId = getBeijingPeriods(new Date(wallNowMs)).day;
  const resetAtEpochMs = getApplausePeriodEndMs('day', dayId);
  return resetAtEpochMs === null ? null : { dayId, resetAtEpochMs };
}

const dayIdSchema = z.string().refine(isDayId, 'Invalid Beijing day id');
const resetAtEpochMsSchema = z.number().int().safe().positive();
const quotaValueSchema = z.object({
  policy: z.literal(APPLAUSE_QUOTA_POLICY),
  dayId: dayIdSchema,
  remaining: z.number().int().min(0).max(APPLAUSE_DAILY_QUOTA_THRESHOLD),
  resetAtEpochMs: resetAtEpochMsSchema,
}).superRefine(({ dayId, resetAtEpochMs }, context) => {
  if (getApplausePeriodEndMs('day', dayId) !== resetAtEpochMs) {
    context.addIssue({ code: 'custom', path: ['resetAtEpochMs'], message: 'Invalid reset boundary' });
  }
});
const characterQuotaValueSchema = z.object({
  policy: z.literal(APPLAUSE_CHARACTER_QUOTA_POLICY),
  characterId: z.number().int().safe().positive().refine(
    (characterId) => Boolean(getActiveApplauseCharacterById(characterId)),
    'Unknown character id',
  ),
  dayId: dayIdSchema,
  remaining: z.number().int().min(0).max(APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD),
  resetAtEpochMs: resetAtEpochMsSchema,
}).superRefine(({ dayId, resetAtEpochMs }, context) => {
  if (getApplausePeriodEndMs('day', dayId) !== resetAtEpochMs) {
    context.addIssue({ code: 'custom', path: ['resetAtEpochMs'], message: 'Invalid reset boundary' });
  }
});
const quotaRequestRecordSchema = z.object({
  dayId: dayIdSchema,
  resetAtEpochMs: resetAtEpochMsSchema,
  hasLocalAuthority: z.boolean(),
}).superRefine(({ dayId, resetAtEpochMs }, context) => {
  if (getApplausePeriodEndMs('day', dayId) !== resetAtEpochMs) {
    context.addIssue({ code: 'custom', path: ['resetAtEpochMs'], message: 'Invalid reset boundary' });
  }
});
const quotaSessionCharacterSchema = z.object({
  characterId: z.number().int().safe().positive().refine(
    (characterId) => Boolean(getActiveApplauseCharacterById(characterId)),
    'Unknown character id',
  ),
  request: quotaRequestRecordSchema,
  localSnapshot: characterQuotaValueSchema.optional(),
});
const quotaSessionFields = {
  sessionKey: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/u),
  request: quotaRequestRecordSchema,
  localSnapshot: quotaValueSchema.optional(),
  characters: z.array(quotaSessionCharacterSchema).max(1000),
};
const quotaSessionDataSchema = z.object(quotaSessionFields).superRefine((record, context) => {
  if (record.request.hasLocalAuthority !== Boolean(record.localSnapshot)) {
    context.addIssue({ code: 'custom', path: ['request'], message: 'Authority marker mismatch' });
  }
  if (record.localSnapshot && (
    record.localSnapshot.dayId !== record.request.dayId
    || record.localSnapshot.resetAtEpochMs !== record.request.resetAtEpochMs
  )) {
    context.addIssue({ code: 'custom', path: ['localSnapshot'], message: 'Snapshot window mismatch' });
  }
  const seen = new Set<number>();
  for (const [index, character] of record.characters.entries()) {
    if (seen.has(character.characterId)) {
      context.addIssue({ code: 'custom', path: ['characters', index, 'characterId'], message: 'Duplicate character' });
    }
    seen.add(character.characterId);
    if (
      character.request.dayId !== record.request.dayId
      || character.request.resetAtEpochMs !== record.request.resetAtEpochMs
      || character.request.hasLocalAuthority !== Boolean(character.localSnapshot)
      || (character.localSnapshot && (
        character.localSnapshot.characterId !== character.characterId
        || character.localSnapshot.dayId !== record.request.dayId
        || character.localSnapshot.resetAtEpochMs !== record.request.resetAtEpochMs
      ))
    ) {
      context.addIssue({ code: 'custom', path: ['characters', index], message: 'Character snapshot mismatch' });
    }
  }
});

function migrateLegacySession(
  value: z.input<typeof quotaSessionDataSchema>,
  context: z.RefinementCtx,
): { schemaVersion: 2 | 3; data: ApplauseQuotaSessionRecord } | typeof z.NEVER {
  const parsed = quotaSessionDataSchema.safeParse(value);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) context.addIssue({ code: 'custom', path: issue.path, message: issue.message });
    return z.NEVER;
  }
  return { schemaVersion: 3, data: parsed.data };
}

const legacyQuotaSessionV2Schema = z.object({
  schemaVersion: z.literal(2),
  ...quotaSessionFields,
  characters: z.undefined().optional(),
}).transform((value, context) => migrateLegacySession({ ...value, characters: [] }, context));
const legacyQuotaSessionV3Schema = z.object({
  schemaVersion: z.literal(3),
  ...quotaSessionFields,
}).transform((value, context) => migrateLegacySession(value, context));
const currentQuotaSessionSchema = createEnvelopeSchema(
  APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION,
  quotaSessionDataSchema,
);
const quotaSessionCodec = createVersionedEnvelopeCodec({
  schemaVersion: APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION,
  dataSchema: quotaSessionDataSchema,
  persistedSchema: z.union([
    legacyQuotaSessionV2Schema,
    legacyQuotaSessionV3Schema,
    currentQuotaSessionSchema,
  ]),
  migrate: (persisted) => persisted.data,
});

const quotaBroadcastDataSchema = z.discriminatedUnion('policy', [
  quotaValueSchema,
  characterQuotaValueSchema,
]);
const legacyQuotaBroadcastSchema = z.object({
  schemaVersion: z.union([z.literal(2), z.literal(3)]),
}).loose().transform((value, context) => {
  const parsed = quotaBroadcastDataSchema.safeParse(value);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) context.addIssue({ code: 'custom', path: issue.path, message: issue.message });
    return z.NEVER;
  }
  return { schemaVersion: value.schemaVersion, data: parsed.data };
});
const currentQuotaBroadcastSchema = createEnvelopeSchema(
  APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION,
  quotaBroadcastDataSchema,
);
const quotaBroadcastCodec = createVersionedEnvelopeCodec({
  schemaVersion: APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION,
  dataSchema: quotaBroadcastDataSchema,
  persistedSchema: z.union([legacyQuotaBroadcastSchema, currentQuotaBroadcastSchema]),
  migrate: (persisted) => persisted.data,
});

export function encodeApplauseQuotaSessionRecord(record: ApplauseQuotaSessionRecord): string {
  return quotaSessionCodec.encodeJson(record);
}

export function parseApplauseQuotaSessionRecord(
  raw: string | null,
  wallNowMs: number,
): ApplauseQuotaSessionRecord | null {
  if (!raw || !Number.isFinite(wallNowMs)) return null;
  const parsed = quotaSessionCodec.safeDecodeJson(raw);
  if (!parsed.success || parsed.data.data.request.resetAtEpochMs <= wallNowMs) return null;
  return parsed.data.data;
}

export function encodeApplauseQuotaBroadcastMessage(
  value: ApplauseQuotaBroadcastMessage,
): z.infer<typeof currentQuotaBroadcastSchema> {
  return quotaBroadcastCodec.encode(value);
}

export function parseApplauseQuotaBroadcastMessage(
  value: unknown,
): ApplauseQuotaBroadcastMessage | null {
  const parsed = quotaBroadcastCodec.safeDecode(value);
  return parsed.success ? parsed.data.data : null;
}

export function quotaAuthorityToValue(authority: ApplauseQuotaAuthority): ApplauseQuotaValue {
  return {
    policy: authority.policy,
    dayId: authority.dayId,
    remaining: authority.remaining,
    resetAtEpochMs: authority.resetAtEpochMs,
  };
}

export function characterQuotaAuthorityToValue(
  authority: ApplauseCharacterQuotaAuthority,
): ApplauseCharacterQuotaValue {
  return {
    policy: authority.policy,
    characterId: authority.characterId,
    dayId: authority.dayId,
    remaining: authority.remaining,
    resetAtEpochMs: authority.resetAtEpochMs,
  };
}
