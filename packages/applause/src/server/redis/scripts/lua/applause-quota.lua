#!lua flags=no-writes,allow-key-locking
local MAX_SAFE = 9007199254740991
local SCRIPT_SCHEMA_VERSION = __APPLAUSE_REDIS_SCRIPT_SCHEMA_VERSION__
local ACCOUNT_MAX_APPLIED = __APPLAUSE_DAILY_QUOTA_MAX_APPLIED__
local CHARACTER_MAX_APPLIED = __APPLAUSE_CHARACTER_DAILY_QUOTA_MAX_APPLIED__
local ACCOUNT_DAY_SCHEMA_VERSION = __APPLAUSE_ACCOUNT_DAY_SCHEMA_VERSION__
local BEIJING_OFFSET_MS = 28800000
local DAY_MS = 86400000

-- The scripts' one integer validator: a JSON number, or the canonical
-- decimal text Redis replies carry, that is an integer in [minimum, maximum].
local function integer_in_range(value, minimum, maximum)
  if type(value) == "string" then
    if value ~= "0" and string.match(value, "^[1-9][0-9]*$") == nil then
      return nil
    end
    value = tonumber(value)
  end
  if type(value) ~= "number" or value < minimum or value > maximum or value % 1 ~= 0 then
    return nil
  end
  return value
end

-- @include account-day-state

local function redis_time_ms()
  local time = redis.call("TIME")
  if type(time) ~= "table" or #time ~= 2 then
    return nil
  end
  local seconds = integer_in_range(time[1], 1, math.floor(MAX_SAFE / 1000))
  local microseconds = integer_in_range(time[2], 0, 999999)
  if seconds == nil or microseconds == nil then
    return nil
  end
  return seconds * 1000 + math.floor(microseconds / 1000)
end

local function encode_result(data)
  return cjson.encode({ schemaVersion = SCRIPT_SCHEMA_VERSION, data = data })
end

local function failure_result()
  return encode_result({ kind = "failure" })
end

if #KEYS ~= 1 or #ARGV ~= 1 or type(ARGV[1]) ~= "string" then
  return failure_result()
end

local command_ok, command = pcall(cjson.decode, ARGV[1])
if not command_ok or type(command) ~= "table"
  or command.schemaVersion ~= SCRIPT_SCHEMA_VERSION
  or type(command.data) ~= "table" then
  return failure_result()
end

local requested_character_id = command.data.characterId
if requested_character_id ~= nil then
  requested_character_id = integer_in_range(requested_character_id, 1, MAX_SAFE)
  if requested_character_id == nil then
    return failure_result()
  end
end

local now = redis_time_ms()
if now == nil then
  return failure_result()
end
local day_bucket = math.floor((now + BEIJING_OFFSET_MS) / DAY_MS)
local reset_at = (day_bucket + 1) * DAY_MS - BEIJING_OFFSET_MS
local raw = redis.pcall("GET", KEYS[1])
if type(raw) == "table" and raw.err ~= nil then
  return failure_result()
end
local account, invalid = decode_account_day_state(raw, day_bucket)
if invalid then
  return failure_result()
end

local characters
if requested_character_id ~= nil then
  characters = {{
    characterId = requested_character_id,
    appliedDelta = character_applied_delta(account, string.format("%.0f", requested_character_id)),
  }}
end
return encode_result({
  kind = "ok",
  quota = {
    appliedDelta = account_applied_delta(account),
    characters = characters,
    redisNowMs = now,
    resetAtMs = reset_at,
  },
})
