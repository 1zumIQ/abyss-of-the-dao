import {
  APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD,
  APPLAUSE_CHARACTER_QUOTA_POLICY,
  APPLAUSE_DAILY_QUOTA_MAX_RESET_SECONDS,
  APPLAUSE_DAILY_QUOTA_THRESHOLD,
  APPLAUSE_QUOTA_POLICY,
} from '@/modules/catalog/applause/domain';
import {
  getActiveApplauseCharacterById,
  getApplausePeriodEndMs,
  getBeijingPeriods,
} from '@/modules/catalog/applause/domain';

export const APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION = 3 as const;
export const APPLAUSE_QUOTA_STORAGE_KEY = 'daoyuan:applause-quota:v3';
export const APPLAUSE_QUOTA_CHANNEL_NAME = 'daoyuan:applause-quota:v3';
export const APPLAUSE_QUOTA_LEGACY_STORAGE_KEYS = ['daoyuan:applause-quota:v2'] as const;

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

export type ApplauseQuotaBroadcastMessage = (
  | ApplauseQuotaValue
  | ApplauseCharacterQuotaValue
) & { schemaVersion: typeof APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION };

export type ApplauseQuotaRequestRecord = {
  dayId: string;
  resetAtEpochMs: number;
  hasLocalAuthority: boolean;
};

export type ApplauseQuotaSessionRecord = {
  schemaVersion: typeof APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION;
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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(value);
  return actual.length === keys.length && actual.every((key) => keys.includes(key));
}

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

function parseQuotaValue(value: unknown): ApplauseQuotaValue | null {
  if (!isPlainObject(value) || !hasExactKeys(value, [
    'policy', 'dayId', 'remaining', 'resetAtEpochMs',
  ])) return null;
  if (
    value.policy !== APPLAUSE_QUOTA_POLICY
    || !isDayId(value.dayId)
    || !isAccountRemaining(value.remaining)
    || typeof value.resetAtEpochMs !== 'number'
    || !Number.isSafeInteger(value.resetAtEpochMs)
  ) return null;
  const expectedReset = getApplausePeriodEndMs('day', value.dayId);
  if (expectedReset !== value.resetAtEpochMs) return null;
  return {
    policy: APPLAUSE_QUOTA_POLICY,
    dayId: value.dayId,
    remaining: value.remaining,
    resetAtEpochMs: value.resetAtEpochMs,
  };
}

function parseCharacterQuotaValue(value: unknown): ApplauseCharacterQuotaValue | null {
  if (!isPlainObject(value) || !hasExactKeys(value, [
    'policy', 'characterId', 'dayId', 'remaining', 'resetAtEpochMs',
  ])) return null;
  if (
    value.policy !== APPLAUSE_CHARACTER_QUOTA_POLICY
    || !Number.isSafeInteger(value.characterId)
    || !getActiveApplauseCharacterById(value.characterId as number)
    || !isDayId(value.dayId)
    || !isCharacterRemaining(value.remaining)
    || typeof value.resetAtEpochMs !== 'number'
    || !Number.isSafeInteger(value.resetAtEpochMs)
  ) return null;
  const expectedReset = getApplausePeriodEndMs('day', value.dayId);
  if (expectedReset !== value.resetAtEpochMs) return null;
  return {
    policy: APPLAUSE_CHARACTER_QUOTA_POLICY,
    characterId: value.characterId as number,
    dayId: value.dayId,
    remaining: value.remaining,
    resetAtEpochMs: value.resetAtEpochMs,
  };
}

function parseQuotaRequestRecord(
  value: unknown,
  wallNowMs: number,
): ApplauseQuotaRequestRecord | null {
  if (!isPlainObject(value) || !hasExactKeys(value, [
    'dayId', 'resetAtEpochMs', 'hasLocalAuthority',
  ])) return null;
  if (
    !isDayId(value.dayId)
    || typeof value.resetAtEpochMs !== 'number'
    || !Number.isSafeInteger(value.resetAtEpochMs)
    || value.resetAtEpochMs <= wallNowMs
    || value.resetAtEpochMs !== getApplausePeriodEndMs('day', value.dayId)
    || typeof value.hasLocalAuthority !== 'boolean'
  ) return null;
  return {
    dayId: value.dayId,
    resetAtEpochMs: value.resetAtEpochMs,
    hasLocalAuthority: value.hasLocalAuthority,
  };
}

export function parseApplauseQuotaSessionRecord(
  raw: string | null,
  wallNowMs: number,
): ApplauseQuotaSessionRecord | null {
  if (!raw || !Number.isFinite(wallNowMs)) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isPlainObject(value)) return null;
  const allowedKeys = value.localSnapshot === undefined
    ? ['schemaVersion', 'sessionKey', 'request', 'characters']
    : ['schemaVersion', 'sessionKey', 'request', 'localSnapshot', 'characters'];
  if (!hasExactKeys(value, allowedKeys) || value.schemaVersion !== APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION) {
    return null;
  }
  if (typeof value.sessionKey !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/u.test(value.sessionKey)) {
    return null;
  }
  const request = parseQuotaRequestRecord(value.request, wallNowMs);
  if (!request || !Array.isArray(value.characters)) return null;

  const localSnapshot = value.localSnapshot === undefined
    ? undefined
    : parseQuotaValue(value.localSnapshot);
  if (
    request.hasLocalAuthority !== Boolean(localSnapshot)
    || (localSnapshot && (
      localSnapshot.dayId !== request.dayId
      || localSnapshot.resetAtEpochMs !== request.resetAtEpochMs
    ))
  ) return null;
  if (value.characters.length > 1000) return null;
  const characters: ApplauseQuotaSessionRecord['characters'] = [];
  const seenCharacterIds = new Set<number>();
  for (const rawCharacter of value.characters) {
    if (!isPlainObject(rawCharacter)) return null;
    const characterKeys = rawCharacter.localSnapshot === undefined
      ? ['characterId', 'request']
      : ['characterId', 'request', 'localSnapshot'];
    if (
      !hasExactKeys(rawCharacter, characterKeys)
      || !Number.isSafeInteger(rawCharacter.characterId)
      || !getActiveApplauseCharacterById(rawCharacter.characterId as number)
      || seenCharacterIds.has(rawCharacter.characterId as number)
    ) return null;
    const characterRequest = parseQuotaRequestRecord(rawCharacter.request, wallNowMs);
    const characterSnapshot = rawCharacter.localSnapshot === undefined
      ? undefined
      : parseCharacterQuotaValue(rawCharacter.localSnapshot);
    if (
      !characterRequest
      || characterRequest.dayId !== request.dayId
      || characterRequest.resetAtEpochMs !== request.resetAtEpochMs
      || characterRequest.hasLocalAuthority !== Boolean(characterSnapshot)
      || (characterSnapshot && (
        characterSnapshot.characterId !== rawCharacter.characterId
        || characterSnapshot.dayId !== request.dayId
        || characterSnapshot.resetAtEpochMs !== request.resetAtEpochMs
      ))
    ) return null;
    seenCharacterIds.add(rawCharacter.characterId as number);
    characters.push({
      characterId: rawCharacter.characterId as number,
      request: characterRequest,
      ...(characterSnapshot ? { localSnapshot: characterSnapshot } : {}),
    });
  }
  return {
    schemaVersion: APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION,
    sessionKey: value.sessionKey,
    request: {
      dayId: request.dayId,
      resetAtEpochMs: request.resetAtEpochMs,
      hasLocalAuthority: request.hasLocalAuthority,
    },
    ...(localSnapshot ? { localSnapshot } : {}),
    characters,
  };
}

export function parseApplauseQuotaBroadcastMessage(
  value: unknown,
): ApplauseQuotaBroadcastMessage | null {
  if (!isPlainObject(value) || value.schemaVersion !== APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION) {
    return null;
  }
  const parsed = value.policy === APPLAUSE_QUOTA_POLICY
    ? parseQuotaValue({
        policy: value.policy,
        dayId: value.dayId,
        remaining: value.remaining,
        resetAtEpochMs: value.resetAtEpochMs,
      })
    : parseCharacterQuotaValue({
        policy: value.policy,
        characterId: value.characterId,
        dayId: value.dayId,
        remaining: value.remaining,
        resetAtEpochMs: value.resetAtEpochMs,
      });
  const expectedKeys = value.policy === APPLAUSE_QUOTA_POLICY
    ? ['schemaVersion', 'policy', 'dayId', 'remaining', 'resetAtEpochMs']
    : ['schemaVersion', 'policy', 'characterId', 'dayId', 'remaining', 'resetAtEpochMs'];
  if (!hasExactKeys(value, expectedKeys)) return null;
  return parsed ? {
    schemaVersion: APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION,
    ...parsed,
  } : null;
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
