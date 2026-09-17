import { describe, expect, it } from 'vitest';
import {
  APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION,
  encodeApplauseQuotaBroadcastMessage,
  encodeApplauseQuotaSessionRecord,
  getClientBeijingDayWindow,
  parseApplauseQuotaBroadcastMessage,
  parseApplauseQuotaAuthorities,
  parseApplauseQuotaSessionRecord,
  type ApplauseCharacterQuotaValue,
  type ApplauseQuotaSessionRecord,
  type ApplauseQuotaValue,
} from './quota';

const DATE = 'Fri, 10 Jul 2026 12:00:00 GMT';
const RESET_AT = Date.parse('2026-07-10T16:00:00.000Z');

function headers(rateLimit = '"applause-day";r=173;t=14400', date = DATE): Headers {
  return new Headers({ Date: date, RateLimit: rateLimit });
}

describe('applause quota header contract', () => {
  it('parses the pinned policy against the independent Beijing midnight', () => {
    expect(parseApplauseQuotaAuthorities(headers(), 250)?.account).toEqual({
      policy: 'applause-day',
      dayId: '2026-07-10',
      remaining: 173,
      resetAtEpochMs: RESET_AT,
      resetDeadlineMono: 14_400_250,
      authorityAtEpochMs: Date.parse(DATE),
    });
  });

  it('parses account and selected-character policies from the same authority', () => {
    expect(parseApplauseQuotaAuthorities(headers(
      '"applause-day";r=173;t=14400, '
      + '"applause-character-day";id=2;r=42;t=14400',
    ), 250)).toEqual({
      account: {
        policy: 'applause-day',
        dayId: '2026-07-10',
        remaining: 173,
        resetAtEpochMs: RESET_AT,
        resetDeadlineMono: 14_400_250,
        authorityAtEpochMs: Date.parse(DATE),
      },
      characters: [{
        policy: 'applause-character-day',
        characterId: 2,
        dayId: '2026-07-10',
        remaining: 42,
        resetAtEpochMs: RESET_AT,
        resetDeadlineMono: 14_400_250,
        authorityAtEpochMs: Date.parse(DATE),
      }],
    });
  });

  it('ignores well-formed unknown policies but rejects duplicate target policies', () => {
    expect(parseApplauseQuotaAuthorities(headers(
      '"another-policy";flag;token=abc/def;note="ok", "applause-day";t=14400;r=173',
    ), 0)?.account.remaining).toBe(173);
    expect(parseApplauseQuotaAuthorities(headers(
      '"applause-day";r=173;t=14400, "applause-day";r=172;t=14400',
    ), 0)).toBeNull();
  });

  it.each([
    null,
    'applause-day;r=173;t=14400',
    '"applause-day";r=201;t=14400',
    '"applause-day";r=173;t=0',
    '"applause-day";r=173;t=86401',
    '"applause-day";r=173;t=14400;q=200',
    '"applause-day";r=173;r=172;t=14400',
    '"applause-day";r=173;t=14398',
    '"another-policy";invalid=@, "applause-day";r=173;t=14400',
  ])('rejects malformed or inconsistent RateLimit %p', (rateLimit) => {
    const value = rateLimit === null ? new Headers({ Date: DATE }) : headers(rateLimit);
    expect(parseApplauseQuotaAuthorities(value, 0)).toBeNull();
  });

  it.each([
    'Fri, 10 Jul 2026 12:00:00 UTC',
    'Fri, 10 Jul 2026 12:00:00 GMT, Fri, 10 Jul 2026 12:00:00 GMT',
    'invalid',
  ])('rejects a non-canonical Date anchor %p', (date) => {
    expect(parseApplauseQuotaAuthorities(headers(undefined, date), 0)).toBeNull();
  });
});

describe('applause quota persistence contract', () => {
  const localSnapshot: ApplauseQuotaValue = {
    policy: 'applause-day',
    dayId: '2026-07-10',
    remaining: 17,
    resetAtEpochMs: RESET_AT,
  };
  const record: ApplauseQuotaSessionRecord = {
    sessionKey: 'test_auth_session_key_1234',
    request: {
      dayId: '2026-07-10',
      resetAtEpochMs: RESET_AT,
      hasLocalAuthority: true,
    },
    localSnapshot,
    characters: [],
  };

  it('restores only an internally consistent unexpired local authority', () => {
    expect(parseApplauseQuotaSessionRecord(
      encodeApplauseQuotaSessionRecord(record),
      Date.parse('2026-07-10T12:00:00.000Z'),
    )).toEqual(record);
    expect(parseApplauseQuotaSessionRecord(encodeApplauseQuotaSessionRecord(record), RESET_AT)).toBeNull();

    expect(parseApplauseQuotaSessionRecord(JSON.stringify({
      schemaVersion: 3,
      ...record,
      futureLegacyField: true,
    }), Date.parse('2026-07-10T12:00:00.000Z'))).toEqual(record);
  });

  it('rejects authority flags without a snapshot and snapshots without authority', () => {
    expect(parseApplauseQuotaSessionRecord(JSON.stringify({
      schemaVersion: APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION,
      data: { ...record, localSnapshot: undefined },
    }), Date.parse('2026-07-10T12:00:00.000Z'))).toBeNull();
    expect(parseApplauseQuotaSessionRecord(JSON.stringify({
      schemaVersion: APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION,
      data: { ...record, request: { ...record.request, hasLocalAuthority: false } },
    }), Date.parse('2026-07-10T12:00:00.000Z'))).toBeNull();
  });

  it('uses extensible broadcast envelopes and normalizes legacy v3 payloads', () => {
    const broadcast = encodeApplauseQuotaBroadcastMessage(localSnapshot);
    expect(parseApplauseQuotaBroadcastMessage(broadcast)).toEqual(localSnapshot);
    expect(parseApplauseQuotaBroadcastMessage({
      ...broadcast,
      futureRoot: true,
      data: { ...broadcast.data, futureData: true },
    })).toEqual(localSnapshot);
    expect(parseApplauseQuotaBroadcastMessage({
      schemaVersion: 3,
      ...record.localSnapshot,
    })).toEqual(localSnapshot);
    expect(parseApplauseQuotaBroadcastMessage({ ...broadcast, schemaVersion: 1 })).toBeNull();

    const characterValue: ApplauseCharacterQuotaValue = {
      policy: 'applause-character-day',
      characterId: 2,
      dayId: '2026-07-10',
      remaining: 42,
      resetAtEpochMs: RESET_AT,
    };
    expect(parseApplauseQuotaBroadcastMessage(
      encodeApplauseQuotaBroadcastMessage(characterValue),
    )).toEqual(characterValue);
  });

  it('decodes the shipped v2/v3 legacy and v4 current bytes frozen at the shipped reader', () => {
    // Frozen bytes of the shipped localStorage/postMessage writers (Beijing day
    // 2026-07-10 ends at epoch 1783699200000; character 2 is a shipped active id).
    const frozenQuotaSessionV2Json =
      '{"schemaVersion":2,"sessionKey":"session_key_0123456789abcdef","request":{"dayId":"2026-07-10","resetAtEpochMs":1783699200000,"hasLocalAuthority":false}}';
    const frozenQuotaSessionV3Json =
      '{"schemaVersion":3,"sessionKey":"session_key_0123456789abcdef","request":{"dayId":"2026-07-10","resetAtEpochMs":1783699200000,"hasLocalAuthority":true},"localSnapshot":{"policy":"applause-day","dayId":"2026-07-10","remaining":17,"resetAtEpochMs":1783699200000},"characters":[]}';
    const frozenQuotaSessionV4Json =
      '{"schemaVersion":4,"data":{"sessionKey":"session_key_0123456789abcdef","request":{"dayId":"2026-07-10","resetAtEpochMs":1783699200000,"hasLocalAuthority":true},"localSnapshot":{"policy":"applause-day","dayId":"2026-07-10","remaining":17,"resetAtEpochMs":1783699200000},"characters":[{"characterId":2,"request":{"dayId":"2026-07-10","resetAtEpochMs":1783699200000,"hasLocalAuthority":true},"localSnapshot":{"policy":"applause-character-day","characterId":2,"dayId":"2026-07-10","remaining":42,"resetAtEpochMs":1783699200000}}]}}';
    const frozenQuotaBroadcastV2Json =
      '{"schemaVersion":2,"policy":"applause-day","dayId":"2026-07-10","remaining":173,"resetAtEpochMs":1783699200000}';
    const frozenQuotaBroadcastV3Json =
      '{"schemaVersion":3,"policy":"applause-character-day","characterId":2,"dayId":"2026-07-10","remaining":42,"resetAtEpochMs":1783699200000}';
    const frozenQuotaBroadcastV4Json =
      '{"schemaVersion":4,"data":{"policy":"applause-day","dayId":"2026-07-10","remaining":173,"resetAtEpochMs":1783699200000}}';

    const receivedAt = Date.parse('2026-07-10T12:00:00.000Z');
    const characterValue: ApplauseCharacterQuotaValue = {
      policy: 'applause-character-day',
      characterId: 2,
      dayId: '2026-07-10',
      remaining: 42,
      resetAtEpochMs: RESET_AT,
    };
    expect(parseApplauseQuotaSessionRecord(frozenQuotaSessionV2Json, receivedAt)).toEqual({
      sessionKey: 'session_key_0123456789abcdef',
      request: {
        dayId: '2026-07-10',
        resetAtEpochMs: RESET_AT,
        hasLocalAuthority: false,
      },
      characters: [],
    });
    expect(parseApplauseQuotaSessionRecord(frozenQuotaSessionV3Json, receivedAt)).toEqual({
      sessionKey: 'session_key_0123456789abcdef',
      request: {
        dayId: '2026-07-10',
        resetAtEpochMs: RESET_AT,
        hasLocalAuthority: true,
      },
      localSnapshot,
      characters: [],
    });
    expect(parseApplauseQuotaSessionRecord(frozenQuotaSessionV4Json, receivedAt)).toEqual({
      sessionKey: 'session_key_0123456789abcdef',
      request: {
        dayId: '2026-07-10',
        resetAtEpochMs: RESET_AT,
        hasLocalAuthority: true,
      },
      localSnapshot,
      characters: [{
        characterId: 2,
        request: {
          dayId: '2026-07-10',
          resetAtEpochMs: RESET_AT,
          hasLocalAuthority: true,
        },
        localSnapshot: characterValue,
      }],
    });

    expect(parseApplauseQuotaBroadcastMessage(JSON.parse(frozenQuotaBroadcastV2Json)))
      .toEqual({ ...localSnapshot, remaining: 173 });
    expect(parseApplauseQuotaBroadcastMessage(JSON.parse(frozenQuotaBroadcastV3Json)))
      .toEqual(characterValue);
    expect(parseApplauseQuotaBroadcastMessage(JSON.parse(frozenQuotaBroadcastV4Json)))
      .toEqual({ ...localSnapshot, remaining: 173 });
  });

  it('computes the local marker window at Beijing midnight', () => {
    expect(getClientBeijingDayWindow(Date.parse('2026-07-10T15:59:59.000Z'))).toEqual({
      dayId: '2026-07-10',
      resetAtEpochMs: RESET_AT,
    });
    expect(getClientBeijingDayWindow(RESET_AT)).toEqual({
      dayId: '2026-07-11',
      resetAtEpochMs: Date.parse('2026-07-11T16:00:00.000Z'),
    });
  });
});
