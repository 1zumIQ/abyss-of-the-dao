import { APPLAUSE_DAILY_QUOTA_MAX_APPLIED } from '../../applause/contracts';

export const APPLAUSE_QUOTA_READ_OK = 1 as const;
export const APPLAUSE_QUOTA_READ_FAILURE = -1 as const;

export const APPLAUSE_QUOTA_SCRIPT = String.raw`#!lua flags=allow-key-locking
local MAX_SAFE = 9007199254740991
local OK = ${APPLAUSE_QUOTA_READ_OK}
local FAILURE = ${APPLAUSE_QUOTA_READ_FAILURE}
local MAX_APPLIED = ${APPLAUSE_DAILY_QUOTA_MAX_APPLIED}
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

local function read_applied_delta(raw, current_bucket)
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

if #KEYS ~= 1 or #ARGV ~= 0 then
  return { FAILURE }
end

local now = redis_time_ms()
if now == nil then
  return { FAILURE }
end
local day_bucket = math.floor((now + BEIJING_OFFSET_MS) / DAY_MS)
local reset_at = (day_bucket + 1) * DAY_MS - BEIJING_OFFSET_MS
local raw = redis.pcall("GET", KEYS[1])
if type(raw) == "table" and raw.err ~= nil then
  return { FAILURE }
end
local applied_delta, invalid = read_applied_delta(raw, day_bucket)
if invalid then
  return { FAILURE }
end

return { OK, applied_delta, now, reset_at }
`;
