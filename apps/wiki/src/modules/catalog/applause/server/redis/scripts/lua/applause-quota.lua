#!lua flags=allow-key-locking
local MAX_SAFE = 9007199254740991
local OK = __APPLAUSE_QUOTA_READ_OK__
local FAILURE = __APPLAUSE_QUOTA_READ_FAILURE__
local SCRIPT_SCHEMA_VERSION = __APPLAUSE_REDIS_SCRIPT_SCHEMA_VERSION__
local ACCOUNT_MAX_APPLIED = __APPLAUSE_DAILY_QUOTA_MAX_APPLIED__
local CHARACTER_MAX_APPLIED = __APPLAUSE_CHARACTER_DAILY_QUOTA_MAX_APPLIED__
local ACCOUNT_DAY_SCHEMA_VERSION = __APPLAUSE_ACCOUNT_DAY_SCHEMA_VERSION__
local ACCOUNT_DAY_MAX_CHARACTER_ENTRIES = __APPLAUSE_ACCOUNT_DAY_MAX_CHARACTER_ENTRIES__
local BEIJING_OFFSET_MS = 28800000
local DAY_MS = 86400000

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
  if type(requested_character_id) ~= "number"
    or requested_character_id < 1 or requested_character_id > MAX_SAFE
    or requested_character_id % 1 ~= 0 then
    return failure_result()
  end
  requested_character_id = tostring(requested_character_id)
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

local characters = {}
if requested_character_id ~= nil then
  characters[1] = {
    characterId = tonumber(requested_character_id),
    appliedDelta = character_applied_delta(account, requested_character_id),
  }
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
