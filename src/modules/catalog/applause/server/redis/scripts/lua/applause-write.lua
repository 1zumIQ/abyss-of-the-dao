#!lua flags=allow-key-locking
local MAX_SAFE = 9007199254740991
local SOURCE_DENIED = __APPLAUSE_WRITE_SOURCE_DENIED__
local APPLIED = __APPLAUSE_WRITE_APPLIED__
local GLOBAL_DENIED = __APPLAUSE_WRITE_GLOBAL_DENIED__
local QUOTA_DENIED = __APPLAUSE_WRITE_QUOTA_DENIED__
local FAILURE = __APPLAUSE_WRITE_FAILURE__

local SOURCE_TTL_MS = 172801000
local BEIJING_OFFSET_MS = 28800000
local DAY_MS = 86400000
local ACCOUNT_TTL_SAFETY_MS = 1000
local ACCOUNT_THRESHOLD = __APPLAUSE_DAILY_QUOTA_THRESHOLD__
local ACCOUNT_MAX_APPLIED = __APPLAUSE_DAILY_QUOTA_MAX_APPLIED__
local CHARACTER_THRESHOLD = __APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD__
local CHARACTER_MAX_APPLIED = __APPLAUSE_CHARACTER_DAILY_QUOTA_MAX_APPLIED__
local MAX_BATCH_DELTA = __APPLAUSE_MAX_BATCH_DELTA__
local MAX_CHARACTER_ENTRIES = 1000
local GLOBAL_WRITE_LIMIT = 2000
local GLOBAL_DELTA_LIMIT = 100000
local GLOBAL_BUCKET_FIELD = __APPLAUSE_GLOBAL_BUCKET_FIELD__
local GLOBAL_WRITES_FIELD = __APPLAUSE_GLOBAL_WRITES_FIELD__
local GLOBAL_DELTAS_FIELD = __APPLAUSE_GLOBAL_DELTAS_FIELD__
local GLOBAL_FIELD_COUNT = 3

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

local function valid_stored_integer_between(value, minimum, maximum)
  return type(value) == "number"
    and value >= minimum
    and value <= maximum
    and value % 1 == 0
end

local function decode_account_state(raw, current_bucket)
  if raw == false or raw == nil then
    return { 1, current_bucket, 0 }, false
  end
  if type(raw) ~= "string" then
    return nil, true
  end
  local decoded_ok, decoded = pcall(cjson.decode, raw)
  if not decoded_ok or type(decoded) ~= "table" or #decoded ~= 3 then
    return nil, true
  end
  if not valid_stored_integer_between(decoded[1], 1, 1)
    or not valid_stored_integer_between(decoded[2], 0, MAX_SAFE) then
    return nil, true
  end
  local stored_bucket = decoded[2]
  if stored_bucket > current_bucket then
    return nil, true
  end
  if stored_bucket < current_bucket then
    return { 1, current_bucket, 0 }, false
  end
  if not valid_stored_integer_between(decoded[3], 0, ACCOUNT_MAX_APPLIED) then
    return nil, true
  end
  return decoded, false
end

local function decode_character_state(raw, current_bucket)
  if raw == false or raw == nil then
    return { 1, current_bucket, {} }, false, 0
  end
  if type(raw) ~= "string" then
    return nil, true, 0
  end
  local decoded_ok, decoded = pcall(cjson.decode, raw)
  if not decoded_ok or type(decoded) ~= "table" or #decoded ~= 3 then
    return nil, true, 0
  end
  if not valid_stored_integer_between(decoded[1], 1, 1)
    or not valid_stored_integer_between(decoded[2], 0, MAX_SAFE) then
    return nil, true, 0
  end
  local stored_bucket = decoded[2]
  if stored_bucket > current_bucket then
    return nil, true, 0
  end
  if stored_bucket < current_bucket then
    return { 1, current_bucket, {} }, false, 0
  end

  local characters = decoded[3]
  if type(characters) ~= "table"
    or #characters % 2 ~= 0
    or #characters > MAX_CHARACTER_ENTRIES * 2 then
    return nil, true, 0
  end
  local previous_id = 0
  local character_sum = 0
  for index = 1, #characters, 2 do
    local character_id = characters[index]
    local applied_delta = characters[index + 1]
    if not valid_stored_integer_between(character_id, 1, MAX_SAFE)
      or character_id <= previous_id
      or not valid_stored_integer_between(applied_delta, 1, CHARACTER_MAX_APPLIED) then
      return nil, true, 0
    end
    previous_id = character_id
    character_sum = character_sum + applied_delta
  end
  return decoded, false, character_sum
end

local function character_applied(characters, character_id)
  for index = 1, #characters, 2 do
    local stored_id = characters[index]
    if stored_id == character_id then
      return characters[index + 1]
    end
    if stored_id > character_id then
      return 0
    end
  end
  return 0
end

local function set_character_applied(characters, character_id, applied_delta)
  for index = 1, #characters, 2 do
    local stored_id = characters[index]
    if stored_id == character_id then
      characters[index + 1] = applied_delta
      return true
    end
    if stored_id > character_id then
      if #characters >= MAX_CHARACTER_ENTRIES * 2 then
        return false
      end
      table.insert(characters, index, character_id)
      table.insert(characters, index + 1, applied_delta)
      return true
    end
  end
  if #characters >= MAX_CHARACTER_ENTRIES * 2 then
    return false
  end
  characters[#characters + 1] = character_id
  characters[#characters + 1] = applied_delta
  return true
end

local function quota_result(code, account, character_state, ids, now, reset_at)
  local result = { code, account[3], now, reset_at }
  for index = 1, #ids do
    result[#result + 1] = character_applied(character_state[3], ids[index])
  end
  return result
end

local function decode_state(raw, expected_length)
  if raw == false or raw == nil then
    return nil, false
  end
  if type(raw) ~= "string" then
    return nil, true
  end
  local decoded_ok, decoded = pcall(cjson.decode, raw)
  if not decoded_ok or type(decoded) ~= "table" or #decoded ~= expected_length then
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

local function decode_global_state(raw_bucket, raw_writes, raw_deltas, now)
  local current_bucket = math.floor(now / 60000)
  if is_missing(raw_bucket) and is_missing(raw_writes) and is_missing(raw_deltas) then
    return { current_bucket, 0, 0 }, false
  end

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

local function global_writes(global)
  return {
    GLOBAL_BUCKET_FIELD, global[1],
    GLOBAL_WRITES_FIELD, global[2],
    GLOBAL_DELTAS_FIELD, global[3],
  }
end

if #KEYS ~= 4 or #ARGV < 10 or (#ARGV - 8) % 2 ~= 0 then
  return { FAILURE }
end

local pair_count = (#ARGV - 8) / 2
if pair_count < 1 or pair_count > 50 then
  return { FAILURE }
end

local now = redis_time_ms()
local source_write_limit = canonical_integer_text(ARGV[1], 1, MAX_SAFE)
local source_delta_10s_limit = canonical_integer_text(ARGV[2], 1, MAX_SAFE)
local source_delta_10m_limit = canonical_integer_text(ARGV[3], 1, MAX_SAFE)
local source_delta_24h_limit = canonical_integer_text(ARGV[4], 1, MAX_SAFE)
local day = ARGV[5]
local week = ARGV[6]
local month = ARGV[7]
local year = ARGV[8]
if now == nil or source_write_limit == nil or source_delta_10s_limit == nil
  or source_delta_10m_limit == nil or source_delta_24h_limit == nil
  or string.match(day, "^%d%d%d%d%-%d%d%-%d%d$") == nil
  or string.match(week, "^%d%d%d%d%-W%d%d$") == nil
  or string.match(month, "^%d%d%d%d%-%d%d$") == nil
  or string.match(year, "^%d%d%d%d$") == nil then
  return { FAILURE }
end

local ids = {}
local deltas = {}
local seen_ids = {}
local total_delta = 0
for pair_index = 1, pair_count do
  local argument_index = 9 + (pair_index - 1) * 2
  local id_text = ARGV[argument_index]
  local delta = canonical_integer_text(ARGV[argument_index + 1], 1, 100)
  local id = canonical_integer_text(id_text, 1, MAX_SAFE)
  if id == nil or delta == nil or seen_ids[id_text] then
    return { FAILURE }
  end
  seen_ids[id_text] = true
  ids[pair_index] = id
  deltas[pair_index] = delta
  total_delta = total_delta + delta
  if total_delta > MAX_BATCH_DELTA then
    return { FAILURE }
  end
end

local day_bucket = math.floor((now + BEIJING_OFFSET_MS) / DAY_MS)
local account_reset_at = (day_bucket + 1) * DAY_MS - BEIJING_OFFSET_MS
local raw_account = redis.pcall("GET", KEYS[3])
if type(raw_account) == "table" and raw_account.err ~= nil then
  return { FAILURE }
end
local account, account_invalid = decode_account_state(raw_account, day_bucket)
if account_invalid then
  return { FAILURE }
end
local raw_character_state = redis.pcall("GET", KEYS[4])
if type(raw_character_state) == "table" and raw_character_state.err ~= nil then
  return { FAILURE }
end
local character_state, character_state_invalid, character_sum = decode_character_state(
  raw_character_state,
  day_bucket
)
if character_state_invalid or character_sum > account[3] then
  return { FAILURE }
end
if account[3] >= ACCOUNT_THRESHOLD then
  return quota_result(QUOTA_DENIED, account, character_state, ids, now, account_reset_at)
end
for pair_index = 1, pair_count do
  if character_applied(character_state[3], ids[pair_index]) >= CHARACTER_THRESHOLD then
    return quota_result(QUOTA_DENIED, account, character_state, ids, now, account_reset_at)
  end
end

local raw_source = redis.pcall("GET", KEYS[2])
if type(raw_source) == "table" and raw_source.err ~= nil then
  return { FAILURE }
end
local source, source_invalid = decode_state(raw_source, 17)
if source_invalid then
  return { FAILURE }
end
if source == nil then
  source = new_source_state(now)
end

local source_write_allowed, source_write_reset, source_write_invalid = consume_sliding(
  source, 2, now, 10000, 1, source_write_limit
)
if source_write_invalid then
  return { FAILURE }
end
if not source_write_allowed then
  return { SOURCE_DENIED, retry_after_ms(source_write_reset, now) }
end

local fields = {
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
local global, global_invalid = decode_global_state(stored[1], stored[2], stored[3], now)
if global_invalid then
  return { FAILURE }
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
      return { FAILURE }
    end
  end
end

local function persist_limiter_state(source_state, writes)
  redis.call("SET", KEYS[2], cjson.encode(source_state), "PX", SOURCE_TTL_MS)
  redis.call("HSET", KEYS[1], unpack(writes))
end

local global_write_allowed, global_write_invalid, global_write_reset = consume_global(
  global, 2, now, 1, GLOBAL_WRITE_LIMIT
)
if global_write_invalid then
  return { FAILURE }
end
if not global_write_allowed then
  persist_limiter_state(source, global_writes(global))
  return { GLOBAL_DENIED, retry_after_ms(global_write_reset, now) }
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
  return { FAILURE }
end
if not delta_10s_allowed or not delta_10m_allowed or not delta_24h_allowed then
  -- Source write already charged; recompute its retry against that final state.
  -- Peer delta windows were not charged — use prepare retry_at values as-is.
  local source_write_retry, source_write_retry_invalid = sliding_retry_at(
    source[3], source[5], now, 10000, 1, source_write_limit
  )
  if source_write_retry_invalid then
    return { FAILURE }
  end
  local denied_reset = math.max(
    source_write_retry, delta_10s_reset, delta_10m_reset, delta_24h_reset
  )
  persist_limiter_state(source, global_writes(global))
  return { SOURCE_DENIED, retry_after_ms(denied_reset, now) }
end
commit_sliding(source, 6, total_delta)
commit_sliding(source, 10, total_delta)
commit_sliding(source, 14, total_delta)

local global_delta_allowed, global_delta_invalid, global_delta_reset = consume_global(
  global, 3, now, total_delta, GLOBAL_DELTA_LIMIT
)
if global_delta_invalid then
  return { FAILURE }
end
if not global_delta_allowed then
  persist_limiter_state(source, global_writes(global))
  return { GLOBAL_DENIED, retry_after_ms(global_delta_reset, now) }
end

local account_applied = account[3] + total_delta
if account_applied < 1 or account_applied > ACCOUNT_MAX_APPLIED then
  return { FAILURE }
end
account[3] = account_applied

for pair_index = 1, pair_count do
  local character_id = ids[pair_index]
  local character_total = character_applied(character_state[3], character_id) + deltas[pair_index]
  if character_total < 1 or character_total > CHARACTER_MAX_APPLIED
    or not set_character_applied(character_state[3], character_id, character_total) then
    return { FAILURE }
  end
end

local result = quota_result(APPLIED, account, character_state, ids, now, account_reset_at)
local writes = global_writes(global)
for pair_index = 1, pair_count do
  local delta = deltas[pair_index]
  for count_index = 1, 5 do
    local flat_index = GLOBAL_FIELD_COUNT + (pair_index - 1) * 5 + count_index
    local old = canonical_stored_count(stored[flat_index])
    -- Counts were pre-validated; re-check remains a defensive invariant.
    if old == nil or old + delta > MAX_SAFE then
      return { FAILURE }
    end
    local updated = old + delta
    writes[#writes + 1] = fields[flat_index]
    writes[#writes + 1] = updated
    result[#result + 1] = updated
  end
end

redis.call("SET", KEYS[2], cjson.encode(source), "PX", SOURCE_TTL_MS)
redis.call(
  "SET",
  KEYS[3],
  cjson.encode(account),
  "PX",
  account_reset_at - now + ACCOUNT_TTL_SAFETY_MS
)
redis.call(
  "SET",
  KEYS[4],
  cjson.encode(character_state),
  "PX",
  account_reset_at - now + ACCOUNT_TTL_SAFETY_MS
)
redis.call("HSET", KEYS[1], unpack(writes))
return result
