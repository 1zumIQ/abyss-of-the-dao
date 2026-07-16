#!lua flags=allow-key-locking
local MAX_SAFE = 9007199254740991
local OK = __APPLAUSE_QUOTA_READ_OK__
local FAILURE = __APPLAUSE_QUOTA_READ_FAILURE__
local MAX_APPLIED = __APPLAUSE_DAILY_QUOTA_MAX_APPLIED__
local CHARACTER_MAX_APPLIED = __APPLAUSE_CHARACTER_DAILY_QUOTA_MAX_APPLIED__
local MAX_CHARACTER_ENTRIES = 1000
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

local function valid_stored_integer(value, minimum, maximum)
  return type(value) == "number"
    and value >= minimum
    and value <= maximum
    and value % 1 == 0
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

local function read_account_state(raw, current_bucket)
  if raw == false or raw == nil then
    return 0, false
  end
  if type(raw) ~= "string" then
    return nil, true
  end
  local decoded_ok, decoded = pcall(cjson.decode, raw)
  if not decoded_ok or type(decoded) ~= "table" or #decoded ~= 3 then
    return nil, true
  end
  if not valid_stored_integer(decoded[1], 1, 1)
    or not valid_stored_integer(decoded[2], 0, MAX_SAFE) then
    return nil, true
  end
  local stored_bucket = decoded[2]
  if stored_bucket > current_bucket then
    return nil, true
  end
  if stored_bucket < current_bucket then
    return 0, false
  end
  if not valid_stored_integer(decoded[3], 0, MAX_APPLIED) then
    return nil, true
  end
  return decoded[3], false
end

local function read_character_state(raw, current_bucket)
  if raw == false or raw == nil then
    return {}, 0, false
  end
  if type(raw) ~= "string" then
    return nil, 0, true
  end
  local decoded_ok, decoded = pcall(cjson.decode, raw)
  if not decoded_ok or type(decoded) ~= "table" or #decoded ~= 3 then
    return nil, 0, true
  end
  if not valid_stored_integer(decoded[1], 1, 1)
    or not valid_stored_integer(decoded[2], 0, MAX_SAFE) then
    return nil, 0, true
  end
  local stored_bucket = decoded[2]
  if stored_bucket > current_bucket then
    return nil, 0, true
  end
  if stored_bucket < current_bucket then
    return {}, 0, false
  end
  local characters = decoded[3]
  if type(characters) ~= "table"
    or #characters % 2 ~= 0
    or #characters > MAX_CHARACTER_ENTRIES * 2 then
    return nil, 0, true
  end
  local previous_id = 0
  local character_sum = 0
  for index = 1, #characters, 2 do
    local character_id = characters[index]
    local applied_delta = characters[index + 1]
    if not valid_stored_integer(character_id, 1, MAX_SAFE)
      or character_id <= previous_id
      or not valid_stored_integer(applied_delta, 1, CHARACTER_MAX_APPLIED) then
      return nil, 0, true
    end
    previous_id = character_id
    character_sum = character_sum + applied_delta
  end
  return characters, character_sum, false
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

if #KEYS ~= 2 or #ARGV > 1 then
  return { FAILURE }
end

local requested_character_id = nil
if #ARGV == 1 then
  requested_character_id = canonical_integer_text(ARGV[1], 1, MAX_SAFE)
  if requested_character_id == nil then
    return { FAILURE }
  end
end

local now = redis_time_ms()
if now == nil then
  return { FAILURE }
end
local day_bucket = math.floor((now + BEIJING_OFFSET_MS) / DAY_MS)
local reset_at = (day_bucket + 1) * DAY_MS - BEIJING_OFFSET_MS
local raw_account = redis.pcall("GET", KEYS[1])
if type(raw_account) == "table" and raw_account.err ~= nil then
  return { FAILURE }
end
local applied_delta, account_invalid = read_account_state(raw_account, day_bucket)
if account_invalid then
  return { FAILURE }
end

local result = { OK, applied_delta, now, reset_at }
if requested_character_id ~= nil then
  local raw_character_state = redis.pcall("GET", KEYS[2])
  if type(raw_character_state) == "table" and raw_character_state.err ~= nil then
    return { FAILURE }
  end
  local characters, character_sum, character_invalid = read_character_state(
    raw_character_state,
    day_bucket
  )
  if character_invalid or character_sum > applied_delta then
    return { FAILURE }
  end
  result[#result + 1] = character_applied(characters, requested_character_id)
end
return result
