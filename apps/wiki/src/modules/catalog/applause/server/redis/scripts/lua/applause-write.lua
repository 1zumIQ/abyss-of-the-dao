#!lua flags=allow-key-locking
local MAX_SAFE = 9007199254740991
local SOURCE_DENIED = __APPLAUSE_WRITE_SOURCE_DENIED__
local APPLIED = __APPLAUSE_WRITE_APPLIED__
local GLOBAL_DENIED = __APPLAUSE_WRITE_GLOBAL_DENIED__
local QUOTA_DENIED = __APPLAUSE_WRITE_QUOTA_DENIED__
local FAILURE = __APPLAUSE_WRITE_FAILURE__
local SCRIPT_SCHEMA_VERSION = __APPLAUSE_REDIS_SCRIPT_SCHEMA_VERSION__

local SOURCE_TTL_MS = 172801000
local SOURCE_SCHEMA_VERSION = __APPLAUSE_SOURCE_LIMITER_SCHEMA_VERSION__
local BEIJING_OFFSET_MS = 28800000
local DAY_MS = 86400000
local ACCOUNT_TTL_SAFETY_MS = 1000
local ACCOUNT_THRESHOLD = __APPLAUSE_DAILY_QUOTA_THRESHOLD__
local ACCOUNT_MAX_APPLIED = __APPLAUSE_DAILY_QUOTA_MAX_APPLIED__
local CHARACTER_THRESHOLD = __APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD__
local CHARACTER_MAX_APPLIED = __APPLAUSE_CHARACTER_DAILY_QUOTA_MAX_APPLIED__
local ACCOUNT_DAY_SCHEMA_VERSION = __APPLAUSE_ACCOUNT_DAY_SCHEMA_VERSION__
local ACCOUNT_DAY_MAX_CHARACTER_ENTRIES = __APPLAUSE_ACCOUNT_DAY_MAX_CHARACTER_ENTRIES__
local MAX_BATCH_DELTA = __APPLAUSE_MAX_BATCH_DELTA__
local GLOBAL_WRITE_LIMIT = 2000
local GLOBAL_DELTA_LIMIT = 100000
local GLOBAL_SCHEMA_VERSION = __APPLAUSE_GLOBAL_LIMITER_SCHEMA_VERSION__
local GLOBAL_STATE_FIELD = __APPLAUSE_GLOBAL_STATE_FIELD__
local GLOBAL_BUCKET_FIELD = __APPLAUSE_GLOBAL_BUCKET_FIELD__
local GLOBAL_WRITES_FIELD = __APPLAUSE_GLOBAL_WRITES_FIELD__
local GLOBAL_DELTAS_FIELD = __APPLAUSE_GLOBAL_DELTAS_FIELD__
local GLOBAL_RETIREMENT_SENTINEL = __APPLAUSE_GLOBAL_LIMIT_RETIREMENT_SENTINEL__
local GLOBAL_FIELD_COUNT = 4

local function canonical_integer_text(value, minimum, maximum)
  if type(value) ~= "string" then
    return nil
  end
  if value ~= "0" and string.match(value, "^[1-9][0-9]*$") == nil then
    return nil
  end
  local parsed = tonumber(value)
  if parsed == nil or parsed < minimum or parsed > maximum or parsed % 1 ~= 0 then
    return nil
  end
  return parsed
end

-- @include account-day-state

local function redis_time_ms()
  local time = redis.call("TIME")
  if type(time) ~= "table" or #time ~= 2 then
    return nil
  end
  local seconds = canonical_integer_text(time[1], 1, math.floor(MAX_SAFE / 1000))
  local microseconds = canonical_integer_text(time[2], 0, 999999)
  if seconds == nil or microseconds == nil then
    return nil
  end
  return seconds * 1000 + math.floor(microseconds / 1000)
end

local function retry_after_ms(reset_at, now)
  return math.max(1, reset_at - now)
end

local function canonical_stored_count(value)
  if value == false or value == nil then
    return 0
  end
  return canonical_integer_text(value, 0, MAX_SAFE)
end

local function valid_stored_integer(value)
  return type(value) == "number"
    and value >= 0
    and value <= MAX_SAFE
    and value % 1 == 0
end

local function set_character_applied_delta(account, character_id, applied_delta, character_count)
  local characters = account.data.characterAppliedDeltas
  if characters[character_id] == nil then
    if character_count >= ACCOUNT_DAY_MAX_CHARACTER_ENTRIES then
      return character_count, false
    end
    character_count = character_count + 1
  end
  characters[character_id] = applied_delta
  return character_count, true
end

local function encode_result(data)
  return cjson.encode({ schemaVersion = SCRIPT_SCHEMA_VERSION, data = data })
end

local function failure_result()
  return encode_result({ kind = "failure" })
end

local function quota_snapshot(account, character_ids, now, reset_at)
  local characters = {}
  for index = 1, #character_ids do
    characters[index] = {
      characterId = tonumber(character_ids[index]),
      appliedDelta = character_applied_delta(account, character_ids[index]),
    }
  end
  return {
    appliedDelta = account_applied_delta(account),
    characters = characters,
    redisNowMs = now,
    resetAtMs = reset_at,
  }
end

local function valid_source_window(value)
  return type(value) == "table"
    and valid_stored_integer(value.currentBucket)
    and valid_stored_integer(value.currentValue)
    and valid_stored_integer(value.previousBucket)
    and valid_stored_integer(value.previousValue)
end

local function append_source_window(state, window)
  state[#state + 1] = window.currentBucket
  state[#state + 1] = window.currentValue
  state[#state + 1] = window.previousBucket
  state[#state + 1] = window.previousValue
end

local function decode_state(raw, expected_length)
  if raw == false or raw == nil then
    return nil, false
  end
  if type(raw) ~= "string" then
    return nil, true
  end
  local decoded_ok, decoded = pcall(cjson.decode, raw)
  if not decoded_ok or type(decoded) ~= "table" then
    return nil, true
  end

  -- Legacy v1 positional array. It is migration input only.
  if decoded[1] ~= nil then
    if #decoded ~= expected_length then
      return nil, true
    end
    for index = 1, expected_length do
      if not valid_stored_integer(decoded[index]) then
        return nil, true
      end
    end
    if decoded[1] ~= 1 then
      return nil, true
    end
    return decoded, false
  end

  if decoded.schemaVersion ~= SOURCE_SCHEMA_VERSION or type(decoded.data) ~= "table" then
    return nil, true
  end
  local data = decoded.data
  if not valid_source_window(data.write10s)
    or not valid_source_window(data.delta10s)
    or not valid_source_window(data.delta10m)
    or not valid_source_window(data.delta24h) then
    return nil, true
  end
  local state = { 1 }
  append_source_window(state, data.write10s)
  append_source_window(state, data.delta10s)
  append_source_window(state, data.delta10m)
  append_source_window(state, data.delta24h)
  return state, false
end

local function encode_source_state(state)
  return cjson.encode({
    schemaVersion = SOURCE_SCHEMA_VERSION,
    data = {
      write10s = {
        currentBucket = state[2], currentValue = state[3],
        previousBucket = state[4], previousValue = state[5],
      },
      delta10s = {
        currentBucket = state[6], currentValue = state[7],
        previousBucket = state[8], previousValue = state[9],
      },
      delta10m = {
        currentBucket = state[10], currentValue = state[11],
        previousBucket = state[12], previousValue = state[13],
      },
      delta24h = {
        currentBucket = state[14], currentValue = state[15],
        previousBucket = state[16], previousValue = state[17],
      },
    },
  })
end

local function new_source_state(now)
  local bucket10s = math.floor(now / 10000)
  local bucket10m = math.floor(now / 600000)
  local bucket24h = math.floor(now / 86400000)
  return {
    1,
    bucket10s, 0, bucket10s - 1, 0,
    bucket10s, 0, bucket10s - 1, 0,
    bucket10m, 0, bucket10m - 1, 0,
    bucket24h, 0, bucket24h - 1, 0,
  }
end

local function normalize_sliding(state, offset, bucket)
  local current_bucket = state[offset]
  local current_value = state[offset + 1]
  local previous_bucket = state[offset + 2]
  local previous_value = state[offset + 3]

  if previous_bucket > current_bucket or current_bucket > bucket then
    return nil, nil, true
  end
  if current_bucket == bucket then
    if previous_bucket ~= bucket - 1 then
      previous_bucket = bucket - 1
      previous_value = 0
    end
  elseif current_bucket == bucket - 1 then
    previous_bucket = current_bucket
    previous_value = current_value
    current_bucket = bucket
    current_value = 0
  else
    current_bucket = bucket
    current_value = 0
    previous_bucket = bucket - 1
    previous_value = 0
  end

  state[offset] = current_bucket
  state[offset + 1] = current_value
  state[offset + 2] = previous_bucket
  state[offset + 3] = previous_value
  return current_value, previous_value, false
end

local function sliding_allowed_at_offset(current_value, previous_value, offset, window, increment, limit)
  local previous_weight = 1 - (offset / window)
  return current_value + previous_value * previous_weight + increment <= limit
end

local function first_allowed_sliding_offset(current_value, previous_value, window, increment, limit)
  if increment > limit or current_value + increment > limit then
    return nil
  end
  if previous_value == 0 then
    return 0
  end
  local excess = current_value + previous_value + increment - limit
  if excess <= 0 then
    return 0
  end
  local offset = math.min(window, math.max(0, math.ceil((excess / previous_value) * window)))
  while offset < window
    and not sliding_allowed_at_offset(current_value, previous_value, offset, window, increment, limit) do
    offset = offset + 1
  end
  while offset > 0
    and sliding_allowed_at_offset(current_value, previous_value, offset - 1, window, increment, limit) do
    offset = offset - 1
  end
  return offset
end

local function sliding_retry_at(current_value, previous_value, now, window, increment, limit)
  local bucket = math.floor(now / window)
  local bucket_start = bucket * window
  local offset = now - bucket_start
  if sliding_allowed_at_offset(current_value, previous_value, offset, window, increment, limit) then
    return now, false
  end

  local current_bucket_offset = first_allowed_sliding_offset(
    current_value, previous_value, window, increment, limit
  )
  if current_bucket_offset ~= nil then
    return bucket_start + current_bucket_offset, false
  end

  local next_bucket_offset = first_allowed_sliding_offset(
    0, current_value, window, increment, limit
  )
  if next_bucket_offset == nil then
    return nil, true
  end
  return bucket_start + window + next_bucket_offset, false
end

-- Prepare a sliding window for admission:
--   * MAY rewrite bucket rollover metadata into state (safe / intended to persist)
--   * NEVER charges the current-bucket counter (that is commit_sliding only)
-- Name is intentionally not "inspect" — this is not a pure read.
local function prepare_sliding(state, offset, now, window, increment, limit)
  local bucket = math.floor(now / window)
  local current_value, previous_value, invalid = normalize_sliding(state, offset, bucket)
  if invalid then
    return nil, 0, true
  end
  local retry_at, retry_invalid = sliding_retry_at(
    current_value, previous_value, now, window, increment, limit
  )
  if retry_invalid then
    return nil, 0, true
  end
  if retry_at > now then
    return false, retry_at, false
  end
  return true, now, false
end

local function commit_sliding(state, offset, increment)
  state[offset + 1] = state[offset + 1] + increment
end

-- Prior-stage consume: charge immediately (later stages do not refund).
local function consume_sliding(state, offset, now, window, increment, limit)
  local allowed, retry_at, invalid = prepare_sliding(
    state, offset, now, window, increment, limit
  )
  if invalid then
    return nil, 0, true
  end
  if not allowed then
    return false, retry_at, false
  end
  commit_sliding(state, offset, increment)
  return true, now, false
end

local function is_missing(value)
  return value == false or value == nil
end

local function decode_global_state(raw_state, raw_bucket, raw_writes, raw_deltas, now)
  local current_bucket = math.floor(now / 60000)
  if is_missing(raw_state) and is_missing(raw_bucket)
    and is_missing(raw_writes) and is_missing(raw_deltas) then
    return { current_bucket, 0, 0 }, false
  end

  if is_missing(raw_state) then
    local bucket = canonical_integer_text(raw_bucket, 0, MAX_SAFE)
    if bucket == nil or bucket > current_bucket then
      return nil, true
    end
    if bucket < current_bucket then
      return { current_bucket, 0, 0 }, false
    end

    local writes = canonical_integer_text(raw_writes, 0, MAX_SAFE)
    local deltas = canonical_integer_text(raw_deltas, 0, MAX_SAFE)
    if writes == nil or deltas == nil then
      return nil, true
    end
    return { current_bucket, writes, deltas }, false
  end

  if raw_bucket ~= GLOBAL_RETIREMENT_SENTINEL
    or not is_missing(raw_writes) or not is_missing(raw_deltas)
    or type(raw_state) ~= "string" then
    return nil, true
  end
  local decoded_ok, decoded = pcall(cjson.decode, raw_state)
  if not decoded_ok or type(decoded) ~= "table"
    or decoded.schemaVersion ~= GLOBAL_SCHEMA_VERSION
    or type(decoded.data) ~= "table" then
    return nil, true
  end
  local data = decoded.data
  if not valid_stored_integer(data.bucket) or data.bucket > current_bucket then
    return nil, true
  end
  if data.bucket < current_bucket then
    return { current_bucket, 0, 0 }, false
  end
  if not valid_stored_integer(data.writes) or not valid_stored_integer(data.deltas) then
    return nil, true
  end
  return { current_bucket, data.writes, data.deltas }, false
end

local function consume_global(state, value_index, now, increment, limit)
  local bucket = math.floor(now / 60000)
  if state[1] ~= bucket then
    return nil, true, 0
  end
  local updated = state[value_index] + increment
  if updated > MAX_SAFE then
    return nil, true, 0
  end
  state[value_index] = updated
  return updated <= limit, false, (bucket + 1) * 60000
end

local function encode_global_state(global)
  return cjson.encode({
    schemaVersion = GLOBAL_SCHEMA_VERSION,
    data = { bucket = global[1], writes = global[2], deltas = global[3] },
  })
end

local function persist_global_state(global)
  redis.call(
    "HSET",
    KEYS[1],
    GLOBAL_STATE_FIELD, encode_global_state(global),
    GLOBAL_BUCKET_FIELD, GLOBAL_RETIREMENT_SENTINEL
  )
  redis.call("HDEL", KEYS[1], GLOBAL_WRITES_FIELD, GLOBAL_DELTAS_FIELD)
end

if #KEYS ~= 3 or #ARGV ~= 1 or type(ARGV[1]) ~= "string" then
  return failure_result()
end

local command_ok, command = pcall(cjson.decode, ARGV[1])
if not command_ok or type(command) ~= "table"
  or command.schemaVersion ~= SCRIPT_SCHEMA_VERSION
  or type(command.data) ~= "table"
  or type(command.data.limits) ~= "table"
  or type(command.data.periods) ~= "table"
  or type(command.data.increments) ~= "table" then
  return failure_result()
end

local pair_count = #command.data.increments
if pair_count < 1 or pair_count > 50 then
  return failure_result()
end

local now = redis_time_ms()
local source_write_limit = command.data.limits.write10s
local source_delta_10s_limit = command.data.limits.delta10s
local source_delta_10m_limit = command.data.limits.delta10m
local source_delta_24h_limit = command.data.limits.delta24h
local day = command.data.periods.day
local week = command.data.periods.week
local month = command.data.periods.month
local year = command.data.periods.year
if now == nil or source_write_limit == nil or source_delta_10s_limit == nil
  or source_delta_10m_limit == nil or source_delta_24h_limit == nil
  or not valid_stored_integer(source_write_limit) or source_write_limit < 1
  or not valid_stored_integer(source_delta_10s_limit) or source_delta_10s_limit < 1
  or not valid_stored_integer(source_delta_10m_limit) or source_delta_10m_limit < 1
  or not valid_stored_integer(source_delta_24h_limit) or source_delta_24h_limit < 1
  or type(day) ~= "string" or type(week) ~= "string"
  or type(month) ~= "string" or type(year) ~= "string"
  or string.match(day, "^%d%d%d%d%-%d%d%-%d%d$") == nil
  or string.match(week, "^%d%d%d%d%-W%d%d$") == nil
  or string.match(month, "^%d%d%d%d%-%d%d$") == nil
  or string.match(year, "^%d%d%d%d$") == nil then
  return failure_result()
end

local ids = {}
local character_ids = {}
local deltas = {}
local seen_ids = {}
local total_delta = 0
for pair_index = 1, pair_count do
  local increment = command.data.increments[pair_index]
  if type(increment) ~= "table" then
    return failure_result()
  end
  local id = increment.characterId
  local delta = increment.delta
  if not valid_stored_integer(id) or id < 1
    or not valid_stored_integer(delta) or delta < 1 or delta > 100 then
    return failure_result()
  end
  local id_text = tostring(id)
  if seen_ids[id_text] then return failure_result() end
  seen_ids[id_text] = true
  ids[pair_index] = id
  character_ids[pair_index] = id_text
  deltas[pair_index] = delta
  total_delta = total_delta + delta
  if total_delta > MAX_BATCH_DELTA then
    return failure_result()
  end
end

local day_bucket = math.floor((now + BEIJING_OFFSET_MS) / DAY_MS)
local account_reset_at = (day_bucket + 1) * DAY_MS - BEIJING_OFFSET_MS
local raw_account = redis.pcall("GET", KEYS[3])
if type(raw_account) == "table" and raw_account.err ~= nil then
  return failure_result()
end
local account, account_invalid, character_count = decode_account_day_state(
  raw_account,
  day_bucket
)
if account_invalid then
  return failure_result()
end
if account_applied_delta(account) >= ACCOUNT_THRESHOLD then
  return encode_result({
    kind = "quota-rate-limited",
    quota = quota_snapshot(account, character_ids, now, account_reset_at),
  })
end
for pair_index = 1, pair_count do
  if character_applied_delta(account, character_ids[pair_index]) >= CHARACTER_THRESHOLD then
    return encode_result({
      kind = "quota-rate-limited",
      quota = quota_snapshot(account, character_ids, now, account_reset_at),
    })
  end
end

local raw_source = redis.pcall("GET", KEYS[2])
if type(raw_source) == "table" and raw_source.err ~= nil then
  return failure_result()
end
local source, source_invalid = decode_state(raw_source, 17)
if source_invalid then
  return failure_result()
end
if source == nil then
  source = new_source_state(now)
end

local source_write_allowed, source_write_reset, source_write_invalid = consume_sliding(
  source, 2, now, 10000, 1, source_write_limit
)
if source_write_invalid then
  return failure_result()
end
if not source_write_allowed then
  return encode_result({
    kind = "source-rate-limited",
    retryAfterMs = retry_after_ms(source_write_reset, now),
  })
end

local fields = {
  GLOBAL_STATE_FIELD,
  GLOBAL_BUCKET_FIELD,
  GLOBAL_WRITES_FIELD,
  GLOBAL_DELTAS_FIELD,
}
for pair_index = 1, pair_count do
  local id = ids[pair_index]
  local field_offset = GLOBAL_FIELD_COUNT + (pair_index - 1) * 5
  fields[field_offset + 1] = "d:" .. day .. ":" .. id
  fields[field_offset + 2] = "w:" .. week .. ":" .. id
  fields[field_offset + 3] = "m:" .. month .. ":" .. id
  fields[field_offset + 4] = "y:" .. year .. ":" .. id
  fields[field_offset + 5] = "t:" .. id
end

local stored = redis.call("HMGET", KEYS[1], unpack(fields))
local global, global_invalid = decode_global_state(
  stored[1], stored[2], stored[3], stored[4], now
)
if global_invalid then
  return failure_result()
end

-- Validate all count fields before further limiter consumption so corrupt or
-- overflowing character fields fail closed without burning source/global budgets.
-- Source-write may already be charged in the local table; FAILURE never persists.
for pair_index = 1, pair_count do
  local delta = deltas[pair_index]
  for count_index = 1, 5 do
    local flat_index = GLOBAL_FIELD_COUNT + (pair_index - 1) * 5 + count_index
    local old = canonical_stored_count(stored[flat_index])
    if old == nil or old + delta > MAX_SAFE then
      return failure_result()
    end
  end
end

local function persist_limiter_state(source_state, global_state, writes)
  redis.call("SET", KEYS[2], encode_source_state(source_state), "PX", SOURCE_TTL_MS)
  persist_global_state(global_state)
  if #writes > 0 then
    redis.call("HSET", KEYS[1], unpack(writes))
  end
end

local global_write_allowed, global_write_invalid, global_write_reset = consume_global(
  global, 2, now, 1, GLOBAL_WRITE_LIMIT
)
if global_write_invalid then
  return failure_result()
end
if not global_write_allowed then
  persist_limiter_state(source, global, {})
  return encode_result({
    kind = "global-rate-limited",
    retryAfterMs = retry_after_ms(global_write_reset, now),
  })
end

-- Same-stage peer delta windows: prepare all three without charging, then either
-- commit every window on full allow or charge none of them on denial. Prior stages
-- (source write / global write) remain conservatively consumed and may persist.
local delta_10s_allowed, delta_10s_reset, delta_10s_invalid = prepare_sliding(
  source, 6, now, 10000, total_delta, source_delta_10s_limit
)
local delta_10m_allowed, delta_10m_reset, delta_10m_invalid = prepare_sliding(
  source, 10, now, 600000, total_delta, source_delta_10m_limit
)
local delta_24h_allowed, delta_24h_reset, delta_24h_invalid = prepare_sliding(
  source, 14, now, 86400000, total_delta, source_delta_24h_limit
)
if delta_10s_invalid or delta_10m_invalid or delta_24h_invalid then
  return failure_result()
end
if not delta_10s_allowed or not delta_10m_allowed or not delta_24h_allowed then
  -- Source write already charged; recompute its retry against that final state.
  -- Peer delta windows were not charged — use prepare retry_at values as-is.
  local source_write_retry, source_write_retry_invalid = sliding_retry_at(
    source[3], source[5], now, 10000, 1, source_write_limit
  )
  if source_write_retry_invalid then
    return failure_result()
  end
  local denied_reset = math.max(
    source_write_retry, delta_10s_reset, delta_10m_reset, delta_24h_reset
  )
  persist_limiter_state(source, global, {})
  return encode_result({
    kind = "source-rate-limited",
    retryAfterMs = retry_after_ms(denied_reset, now),
  })
end
commit_sliding(source, 6, total_delta)
commit_sliding(source, 10, total_delta)
commit_sliding(source, 14, total_delta)

local global_delta_allowed, global_delta_invalid, global_delta_reset = consume_global(
  global, 3, now, total_delta, GLOBAL_DELTA_LIMIT
)
if global_delta_invalid then
  return failure_result()
end
if not global_delta_allowed then
  persist_limiter_state(source, global, {})
  return encode_result({
    kind = "global-rate-limited",
    retryAfterMs = retry_after_ms(global_delta_reset, now),
  })
end

local account_applied = account_applied_delta(account) + total_delta
if account_applied < 1 or account_applied > ACCOUNT_MAX_APPLIED then
  return failure_result()
end
account.data.accountAppliedDelta = account_applied

for pair_index = 1, pair_count do
  local character_id = character_ids[pair_index]
  local character_total = character_applied_delta(account, character_id) + deltas[pair_index]
  if character_total < 1 or character_total > CHARACTER_MAX_APPLIED then
    return failure_result()
  end
  local character_updated = false
  character_count, character_updated = set_character_applied_delta(
    account,
    character_id,
    character_total,
    character_count
  )
  if not character_updated then
    return failure_result()
  end
end

local result = {
  kind = "applied",
  quota = quota_snapshot(account, character_ids, now, account_reset_at),
  applied = {},
}
local writes = {}
for pair_index = 1, pair_count do
  local delta = deltas[pair_index]
  local applied = { characterId = ids[pair_index], counts = {} }
  for count_index = 1, 5 do
    local flat_index = GLOBAL_FIELD_COUNT + (pair_index - 1) * 5 + count_index
    local old = canonical_stored_count(stored[flat_index])
    -- Counts were pre-validated; re-check remains a defensive invariant.
    if old == nil or old + delta > MAX_SAFE then
      return failure_result()
    end
    local updated = old + delta
    writes[#writes + 1] = fields[flat_index]
    writes[#writes + 1] = updated
    if count_index == 1 then applied.counts.day = updated end
    if count_index == 2 then applied.counts.week = updated end
    if count_index == 3 then applied.counts.month = updated end
    if count_index == 4 then applied.counts.year = updated end
    if count_index == 5 then applied.counts.total = updated end
  end
  result.applied[pair_index] = applied
end

redis.call("SET", KEYS[2], encode_source_state(source), "PX", SOURCE_TTL_MS)
persist_global_state(global)
redis.call(
  "SET",
  KEYS[3],
  cjson.encode(account),
  "PX",
  account_reset_at - now + ACCOUNT_TTL_SAFETY_MS
)
redis.call("HSET", KEYS[1], unpack(writes))
return encode_result(result)
