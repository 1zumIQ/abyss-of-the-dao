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

local function new_account_day_state(day_bucket, account_applied_delta)
  return {
    schemaVersion = ACCOUNT_DAY_SCHEMA_VERSION,
    data = {
      dayBucket = day_bucket,
      accountAppliedDelta = account_applied_delta or 0,
      characterAppliedDeltas = {},
    },
  }
end

local function decode_account_day_state(raw, current_bucket)
  if raw == false or raw == nil then
    return new_account_day_state(current_bucket), false
  end
  if type(raw) ~= "string" then
    return nil, true
  end
  local decoded_ok, decoded = pcall(cjson.decode, raw)
  if not decoded_ok or type(decoded) ~= "table" then
    return nil, true
  end

  -- Legacy v1: [1, dayBucket, accountAppliedDelta]. It is accepted only as
  -- migration input until old writers are fenced and the Beijing-day TTL
  -- has elapsed. Every successful write persists the current envelope.
  if decoded[1] ~= nil then
    local stored_bucket = integer_in_range(decoded[2], 0, current_bucket)
    if #decoded ~= 3 or integer_in_range(decoded[1], 1, 1) == nil or stored_bucket == nil then
      return nil, true
    end
    if stored_bucket < current_bucket then
      return new_account_day_state(current_bucket), false
    end
    local account_applied = integer_in_range(decoded[3], 0, ACCOUNT_MAX_APPLIED)
    if account_applied == nil then
      return nil, true
    end
    return new_account_day_state(current_bucket, account_applied), false
  end

  if decoded.schemaVersion ~= ACCOUNT_DAY_SCHEMA_VERSION
    or type(decoded.data) ~= "table" then
    return nil, true
  end
  local data = decoded.data
  local stored_bucket = integer_in_range(data.dayBucket, 0, current_bucket)
  if stored_bucket == nil then
    return nil, true
  end
  if stored_bucket < current_bucket then
    return new_account_day_state(current_bucket), false
  end
  local account_applied = integer_in_range(data.accountAppliedDelta, 0, ACCOUNT_MAX_APPLIED)
  if account_applied == nil or type(data.characterAppliedDeltas) ~= "table" then
    return nil, true
  end

  local character_total = 0
  local normalized = new_account_day_state(stored_bucket, account_applied)
  for character_id, raw_delta in pairs(data.characterAppliedDeltas) do
    -- JSON object keys are strings; a numeric key means an array was stored.
    local applied_delta = integer_in_range(raw_delta, 1, CHARACTER_MAX_APPLIED)
    if type(character_id) ~= "string"
      or integer_in_range(character_id, 1, MAX_SAFE) == nil
      or applied_delta == nil then
      return nil, true
    end
    character_total = character_total + applied_delta
    if character_total > account_applied then
      return nil, true
    end
    normalized.data.characterAppliedDeltas[character_id] = applied_delta
  end
  return normalized, false
end

local function account_applied_delta(account)
  return account.data.accountAppliedDelta
end

local function character_applied_delta(account, character_id)
  return account.data.characterAppliedDeltas[character_id] or 0
end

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
