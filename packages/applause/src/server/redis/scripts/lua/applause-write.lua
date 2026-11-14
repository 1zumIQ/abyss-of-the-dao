#!lua flags=allow-key-locking
local MAX_SAFE = 9007199254740991
local SCRIPT_SCHEMA_VERSION = __APPLAUSE_REDIS_SCRIPT_SCHEMA_VERSION__

local BEIJING_OFFSET_MS = 28800000
local DAY_MS = 86400000
local ACCOUNT_TTL_SAFETY_MS = 1000
local ACCOUNT_THRESHOLD = __APPLAUSE_DAILY_QUOTA_THRESHOLD__
local ACCOUNT_MAX_APPLIED = __APPLAUSE_DAILY_QUOTA_MAX_APPLIED__
local CHARACTER_THRESHOLD = __APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD__
local CHARACTER_MAX_APPLIED = __APPLAUSE_CHARACTER_DAILY_QUOTA_MAX_APPLIED__
local ACCOUNT_DAY_SCHEMA_VERSION = __APPLAUSE_ACCOUNT_DAY_SCHEMA_VERSION__
local MAX_BATCH_DELTA = __APPLAUSE_MAX_BATCH_DELTA__
local MAX_BATCH_CHARACTERS = __APPLAUSE_MAX_BATCH_CHARACTERS__

local BUDGET_MINUTE_FIELD = __APPLAUSE_BUDGET_MINUTE_FIELD__
local BUDGET_BATCHES_FIELD = __APPLAUSE_BUDGET_BATCHES_FIELD__
local BUDGET_DELTA_FIELD = __APPLAUSE_BUDGET_DELTA_FIELD__
local BUDGET_FIELD_COUNT = 3
local MAX_MINUTE_BATCHES = 2000
local MAX_MINUTE_DELTA = 100000
local MINUTE_MS = 60000
local COUNT_DIMENSIONS = { "day", "week", "month", "year", "total" }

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

if #KEYS ~= 2 or #ARGV ~= 1 or type(ARGV[1]) ~= "string" then
  return failure_result()
end

local command_ok, command = pcall(cjson.decode, ARGV[1])
if not command_ok or type(command) ~= "table"
  or command.schemaVersion ~= SCRIPT_SCHEMA_VERSION
  or type(command.data) ~= "table"
  or type(command.data.periods) ~= "table"
  or type(command.data.increments) ~= "table" then
  return failure_result()
end

local pair_count = #command.data.increments
if pair_count < 1 or pair_count > MAX_BATCH_CHARACTERS then
  return failure_result()
end

local now = redis_time_ms()
local day = command.data.periods.day
local week = command.data.periods.week
local month = command.data.periods.month
local year = command.data.periods.year
if now == nil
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
    or not valid_stored_integer(delta) or delta < 1 or delta > MAX_BATCH_DELTA then
    return failure_result()
  end
  local id_text = string.format("%.0f", id)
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
local raw_account = redis.pcall("GET", KEYS[2])
if type(raw_account) == "table" and raw_account.err ~= nil then
  return failure_result()
end
local account, account_invalid = decode_account_day_state(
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

local fields = { BUDGET_MINUTE_FIELD, BUDGET_BATCHES_FIELD, BUDGET_DELTA_FIELD }
for index = 1, pair_count do
  local id = character_ids[index]
  fields[#fields + 1] = "d:" .. day .. ":" .. id
  fields[#fields + 1] = "w:" .. week .. ":" .. id
  fields[#fields + 1] = "m:" .. month .. ":" .. id
  fields[#fields + 1] = "y:" .. year .. ":" .. id
  fields[#fields + 1] = "t:" .. id
end

local stored = redis.call("HMGET", KEYS[1], unpack(fields))
local minute = math.floor(now / MINUTE_MS)
local batches, applied_delta = 0, 0
if stored[1] ~= false then
  local stored_minute = canonical_integer_text(stored[1], 0, minute)
  if stored_minute == nil then return failure_result() end
  if stored_minute == minute then
    batches = canonical_integer_text(stored[2], 1, MAX_MINUTE_BATCHES)
    applied_delta = canonical_integer_text(stored[3], 1, MAX_MINUTE_DELTA)
    if batches == nil or applied_delta == nil then return failure_result() end
  end
elseif stored[2] ~= false or stored[3] ~= false then
  return failure_result()
end

if batches + 1 > MAX_MINUTE_BATCHES or applied_delta + total_delta > MAX_MINUTE_DELTA then
  return encode_result({
    kind = "global-rate-limited",
    retryAfterMs = retry_after_ms((minute + 1) * MINUTE_MS, now),
  })
end

local writes = {
  BUDGET_MINUTE_FIELD, minute,
  BUDGET_BATCHES_FIELD, batches + 1,
  BUDGET_DELTA_FIELD, applied_delta + total_delta,
}
local applied = {}
for index = 1, pair_count do
  local counts = {}
  local delta = deltas[index]
  for count_index, dimension in ipairs(COUNT_DIMENSIONS) do
    local flat_index = BUDGET_FIELD_COUNT + (index - 1) * #COUNT_DIMENSIONS + count_index
    local old = canonical_stored_count(stored[flat_index])
    if old == nil or old + delta > MAX_SAFE then return failure_result() end
    local updated = old + delta
    writes[#writes + 1] = fields[flat_index]
    writes[#writes + 1] = string.format("%.0f", updated)
    counts[dimension] = updated
  end
  applied[index] = { characterId = ids[index], counts = counts }
end

-- Each quota was below its threshold, so one admitted batch can overshoot
-- it by at most MAX_BATCH_DELTA - 1.
account.data.accountAppliedDelta = account_applied_delta(account) + total_delta
for index = 1, pair_count do
  local id = character_ids[index]
  account.data.characterAppliedDeltas[id] = character_applied_delta(account, id) + deltas[index]
end

local encoded_account = cjson.encode(account)
local encoded_result = encode_result({
  kind = "applied",
  quota = quota_snapshot(account, character_ids, now, account_reset_at),
  applied = applied,
})
redis.call("SET", KEYS[2], encoded_account, "PX", account_reset_at - now + ACCOUNT_TTL_SAFETY_MS)
redis.call("HSET", KEYS[1], unpack(writes))
return encoded_result
