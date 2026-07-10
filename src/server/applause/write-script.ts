export const APPLAUSE_WRITE_SOURCE_DENIED = 0 as const;
export const APPLAUSE_WRITE_APPLIED = 1 as const;
export const APPLAUSE_WRITE_GLOBAL_DENIED = 2 as const;
export const APPLAUSE_WRITE_FAILURE = -1 as const;

export const APPLAUSE_WRITE_SCRIPT = String.raw`#!lua flags=allow-key-locking
local MAX_SAFE = 9007199254740991
local SOURCE_DENIED = ${APPLAUSE_WRITE_SOURCE_DENIED}
local APPLIED = ${APPLAUSE_WRITE_APPLIED}
local GLOBAL_DENIED = ${APPLAUSE_WRITE_GLOBAL_DENIED}
local FAILURE = ${APPLAUSE_WRITE_FAILURE}

local SOURCE_TTL_MS = 172801000
local GLOBAL_TTL_MS = 121000
local GLOBAL_WRITE_LIMIT = 2000
local GLOBAL_DELTA_LIMIT = 100000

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

local function new_global_state(now)
  local bucket1m = math.floor(now / 60000)
  return { 1, bucket1m, 0, bucket1m, 0 }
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

local function consume_sliding(state, offset, now, window, increment, limit)
  local bucket = math.floor(now / window)
  local current_value, previous_value, invalid = normalize_sliding(state, offset, bucket)
  if invalid then
    return nil, 0, true
  end
  local previous_weight = 1 - ((now % window) / window)
  if current_value + previous_value * previous_weight + increment > limit then
    return false, (bucket + 1) * window, false
  end
  state[offset + 1] = current_value + increment
  return true, (bucket + 1) * window, false
end

local function consume_fixed(state, offset, now, window, increment, limit)
  local bucket = math.floor(now / window)
  local stored_bucket = state[offset]
  local stored_value = state[offset + 1]
  if stored_bucket > bucket then
    return nil, true, 0
  end
  if stored_bucket < bucket then
    stored_bucket = bucket
    stored_value = 0
  end
  stored_value = stored_value + increment
  if stored_value > MAX_SAFE then
    return nil, true, 0
  end
  state[offset] = stored_bucket
  state[offset + 1] = stored_value
  return stored_value <= limit, false, (bucket + 1) * window
end

local function persist_limits(source, global)
  redis.call("SET", KEYS[2], cjson.encode(source), "PX", SOURCE_TTL_MS)
  redis.call("SET", KEYS[3], cjson.encode(global), "PX", GLOBAL_TTL_MS)
end

if #KEYS ~= 3 or #ARGV < 10 or (#ARGV - 8) % 2 ~= 0 then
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
  ids[pair_index] = id_text
  deltas[pair_index] = delta
  total_delta = total_delta + delta
  if total_delta > 200 then
    return { FAILURE }
  end
end

local source, source_invalid = decode_state(redis.call("GET", KEYS[2]), 17)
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

local global, global_invalid = decode_state(redis.call("GET", KEYS[3]), 5)
if global_invalid then
  return { FAILURE }
end
if global == nil then
  global = new_global_state(now)
end

local global_write_allowed, global_write_invalid, global_write_reset = consume_fixed(
  global, 2, now, 60000, 1, GLOBAL_WRITE_LIMIT
)
if global_write_invalid then
  return { FAILURE }
end
if not global_write_allowed then
  persist_limits(source, global)
  return { GLOBAL_DENIED, retry_after_ms(global_write_reset, now) }
end

local denied_reset = 0
local delta_10s_allowed, delta_10s_reset, delta_10s_invalid = consume_sliding(
  source, 6, now, 10000, total_delta, source_delta_10s_limit
)
local delta_10m_allowed, delta_10m_reset, delta_10m_invalid = consume_sliding(
  source, 10, now, 600000, total_delta, source_delta_10m_limit
)
local delta_24h_allowed, delta_24h_reset, delta_24h_invalid = consume_sliding(
  source, 14, now, 86400000, total_delta, source_delta_24h_limit
)
if delta_10s_invalid or delta_10m_invalid or delta_24h_invalid then
  return { FAILURE }
end
if not delta_10s_allowed then denied_reset = math.max(denied_reset, delta_10s_reset) end
if not delta_10m_allowed then denied_reset = math.max(denied_reset, delta_10m_reset) end
if not delta_24h_allowed then denied_reset = math.max(denied_reset, delta_24h_reset) end
if denied_reset > 0 then
  persist_limits(source, global)
  return { SOURCE_DENIED, retry_after_ms(denied_reset, now) }
end

local global_delta_allowed, global_delta_invalid, global_delta_reset = consume_fixed(
  global, 4, now, 60000, total_delta, GLOBAL_DELTA_LIMIT
)
if global_delta_invalid then
  return { FAILURE }
end
if not global_delta_allowed then
  persist_limits(source, global)
  return { GLOBAL_DENIED, retry_after_ms(global_delta_reset, now) }
end

local fields = {}
for pair_index = 1, pair_count do
  local id = ids[pair_index]
  local field_offset = (pair_index - 1) * 5
  fields[field_offset + 1] = "d:" .. day .. ":" .. id
  fields[field_offset + 2] = "w:" .. week .. ":" .. id
  fields[field_offset + 3] = "m:" .. month .. ":" .. id
  fields[field_offset + 4] = "y:" .. year .. ":" .. id
  fields[field_offset + 5] = "t:" .. id
end

local stored = redis.call("HMGET", KEYS[1], unpack(fields))
local result = { APPLIED }
local writes = {}
for pair_index = 1, pair_count do
  local delta = deltas[pair_index]
  for count_index = 1, 5 do
    local flat_index = (pair_index - 1) * 5 + count_index
    local old = canonical_stored_count(stored[flat_index])
    if old == nil or old + delta > MAX_SAFE then
      persist_limits(source, global)
      return { FAILURE }
    end
    local updated = old + delta
    writes[(flat_index - 1) * 2 + 1] = fields[flat_index]
    writes[(flat_index - 1) * 2 + 2] = updated
    result[#result + 1] = updated
  end
end

persist_limits(source, global)
redis.call("HSET", KEYS[1], unpack(writes))
return result
`;
