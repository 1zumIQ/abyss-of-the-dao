'use client';

import { authSessionKeySchema } from '@daoyuan/auth/contracts';
import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import {
  APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD,
  APPLAUSE_CHARACTER_QUOTA_POLICY,
  APPLAUSE_DAILY_QUOTA_MAX_RESET_SECONDS,
  APPLAUSE_DAILY_QUOTA_THRESHOLD,
  APPLAUSE_QUOTA_POLICY,
  getApplausePeriodEndMs,
  getBeijingPeriods,
} from '@daoyuan/applause/domain';
import { getActiveApplauseCharacterById } from '@daoyuan/content/character/registry';

export const APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION = 4 as const;
export const APPLAUSE_QUOTA_STORAGE_KEY = 'daoyuan:applause-quota';
export const APPLAUSE_QUOTA_CHANNEL_NAME = 'daoyuan:applause-quota';

export type ApplauseQuotaState =
  | 'unknown'
  | 'provisional'
  | 'authoritative'
  | 'stale'
  | 'exhausted';

export type ApplauseQuotaValue = z.output<typeof quotaValueSchema>;
export type ApplauseCharacterQuotaValue = z.output<typeof characterQuotaValueSchema>;
export type ApplauseQuotaBroadcastMessage = z.output<typeof quotaBroadcastDataSchema>;
export type ApplauseQuotaSessionRecord = z.output<typeof quotaSessionDataSchema>;

type LocalAuthority = {
  resetDeadlineMono: number;
  /** HTTP Date from the server response, used to reject older local authority. */
  authorityAtEpochMs?: number;
};

export type ApplauseQuotaAuthority = ApplauseQuotaValue & LocalAuthority;
export type ApplauseCharacterQuotaAuthority = ApplauseCharacterQuotaValue & LocalAuthority;

export type ApplauseQuotaAuthorities = {
  account: ApplauseQuotaAuthority;
  characters: ApplauseCharacterQuotaAuthority[];
};

type ApplauseQuotaDimensionSnapshot = {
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

type RateLimitWindow = { remaining: number; resetSeconds: number };
type ParsedRateLimits = {
  account: RateLimitWindow;
  characters: Array<RateLimitWindow & { characterId: number }>;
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
    const isAccount = item.value === APPLAUSE_QUOTA_POLICY;
    if (!isAccount && item.value !== APPLAUSE_CHARACTER_QUOTA_POLICY) continue;
    if (item.params.size !== (isAccount ? 2 : 3)) return null;
    const remaining = parseUnsignedInteger(item.params.get('r'));
    const resetSeconds = parseUnsignedInteger(item.params.get('t'));
    const limit = isAccount ? APPLAUSE_DAILY_QUOTA_THRESHOLD : APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD;
    if (
      remaining === null || remaining > limit
      || resetSeconds === null || resetSeconds < 1 || resetSeconds > APPLAUSE_DAILY_QUOTA_MAX_RESET_SECONDS
    ) return null;
    if (isAccount) {
      if (account) return null;
      account = { remaining, resetSeconds };
      continue;
    }
    const characterId = parseUnsignedInteger(item.params.get('id'));
    if (characterId === null || characterIds.has(characterId) || !activeCharacterIdSchema.safeParse(characterId).success) {
      return null;
    }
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

  const window = getClientBeijingDayWindow(serverDateEpochMs);
  if (!window || [rateLimit.account, ...rateLimit.characters].some(({ resetSeconds }) =>
    Math.abs(serverDateEpochMs + resetSeconds * 1000 - window.resetAtEpochMs) > 1000
  )) return null;
  const authority = {
    ...window,
    resetDeadlineMono: receivedAtMono + Math.max(0, window.resetAtEpochMs - serverDateEpochMs),
    authorityAtEpochMs: serverDateEpochMs,
  };
  return {
    account: { policy: APPLAUSE_QUOTA_POLICY, remaining: rateLimit.account.remaining, ...authority },
    characters: rateLimit.characters.map(({ characterId, remaining }) => ({
      policy: APPLAUSE_CHARACTER_QUOTA_POLICY, characterId, remaining, ...authority,
    })),
  };
}

type QuotaWindow = Pick<ApplauseQuotaValue, 'dayId' | 'resetAtEpochMs'>;

export function getClientBeijingDayWindow(wallNowMs: number): QuotaWindow | null {
  if (!Number.isFinite(wallNowMs)) return null;
  const dayId = getBeijingPeriods(new Date(wallNowMs)).day;
  const resetAtEpochMs = getApplausePeriodEndMs('day', dayId);
  return resetAtEpochMs === null ? null : { dayId, resetAtEpochMs };
}

const dayIdSchema = z.string().refine(isDayId, 'Invalid Beijing day id');
const resetAtEpochMsSchema = z.number().int().safe().positive();
const activeCharacterIdSchema = z.number().int().safe().positive().refine(
  (characterId) => Boolean(getActiveApplauseCharacterById(characterId)),
  'Unknown character id',
);

function checkResetBoundary(
  { dayId, resetAtEpochMs }: { dayId: string; resetAtEpochMs: number },
  context: z.RefinementCtx,
): void {
  if (getApplausePeriodEndMs('day', dayId) !== resetAtEpochMs) {
    context.addIssue({ code: 'custom', path: ['resetAtEpochMs'], message: 'Invalid reset boundary' });
  }
}

function sameWindow(left: QuotaWindow, right: QuotaWindow): boolean {
  return left.dayId === right.dayId && left.resetAtEpochMs === right.resetAtEpochMs;
}

const quotaValueSchema = z.object({
  policy: z.literal(APPLAUSE_QUOTA_POLICY),
  dayId: dayIdSchema,
  remaining: z.number().int().min(0).max(APPLAUSE_DAILY_QUOTA_THRESHOLD),
  resetAtEpochMs: resetAtEpochMsSchema,
}).superRefine(checkResetBoundary);
const characterQuotaValueSchema = z.object({
  policy: z.literal(APPLAUSE_CHARACTER_QUOTA_POLICY),
  characterId: activeCharacterIdSchema,
  dayId: dayIdSchema,
  remaining: z.number().int().min(0).max(APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD),
  resetAtEpochMs: resetAtEpochMsSchema,
}).superRefine(checkResetBoundary);
const quotaRequestRecordSchema = z.object({
  dayId: dayIdSchema,
  resetAtEpochMs: resetAtEpochMsSchema,
  hasLocalAuthority: z.boolean(),
}).superRefine(checkResetBoundary);
const quotaSessionCharacterSchema = z.object({
  characterId: activeCharacterIdSchema,
  request: quotaRequestRecordSchema,
  localSnapshot: characterQuotaValueSchema.optional(),
});
const quotaSessionDataSchema = z.object({
  sessionKey: authSessionKeySchema,
  request: quotaRequestRecordSchema,
  localSnapshot: quotaValueSchema.optional(),
  characters: z.array(quotaSessionCharacterSchema).max(1000),
}).superRefine((record, context) => {
  if (record.request.hasLocalAuthority !== Boolean(record.localSnapshot)) {
    context.addIssue({ code: 'custom', path: ['request'], message: 'Authority marker mismatch' });
  }
  if (record.localSnapshot && !sameWindow(record.localSnapshot, record.request)) {
    context.addIssue({ code: 'custom', path: ['localSnapshot'], message: 'Snapshot window mismatch' });
  }
  const seen = new Set<number>();
  for (const [index, character] of record.characters.entries()) {
    if (seen.has(character.characterId)) {
      context.addIssue({ code: 'custom', path: ['characters', index, 'characterId'], message: 'Duplicate character' });
    }
    seen.add(character.characterId);
    if (
      !sameWindow(character.request, record.request)
      || character.request.hasLocalAuthority !== Boolean(character.localSnapshot)
      || (character.localSnapshot && (
        character.localSnapshot.characterId !== character.characterId
        || !sameWindow(character.localSnapshot, record.request)
      ))
    ) {
      context.addIssue({ code: 'custom', path: ['characters', index], message: 'Character snapshot mismatch' });
    }
  }
});

// Current-only session and broadcast lineages; see the README lineage row.
export const quotaSessionCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION,
  dataSchema: quotaSessionDataSchema,
});

const quotaBroadcastDataSchema = z.discriminatedUnion('policy', [
  quotaValueSchema,
  characterQuotaValueSchema,
]);
export const quotaBroadcastCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION,
  dataSchema: quotaBroadcastDataSchema,
});

export function parseApplauseQuotaSessionRecord(
  raw: string | null,
  wallNowMs: number,
): ApplauseQuotaSessionRecord | null {
  if (!raw || !Number.isFinite(wallNowMs)) return null;
  const parsed = quotaSessionCodec.safeDecodeJson(raw);
  if (!parsed.success || parsed.data.data.request.resetAtEpochMs <= wallNowMs) return null;
  return parsed.data.data;
}

export function parseApplauseQuotaBroadcastMessage(
  value: unknown,
): ApplauseQuotaBroadcastMessage | null {
  const parsed = quotaBroadcastCodec.safeDecode(value);
  return parsed.success ? parsed.data.data : null;
}
