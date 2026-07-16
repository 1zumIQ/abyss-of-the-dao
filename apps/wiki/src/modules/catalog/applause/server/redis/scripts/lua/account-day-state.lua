local function valid_account_day_integer(value, minimum, maximum)
  return type(value) == "number"
    and value >= minimum
    and value <= maximum
    and value % 1 == 0
end

local function account_day_table_size(value)
  local size = 0
  for _ in pairs(value) do
    size = size + 1
  end
  return size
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
    return new_account_day_state(current_bucket), false, 0
  end
  if type(raw) ~= "string" then
    return nil, true, 0
  end
  local decoded_ok, decoded = pcall(cjson.decode, raw)
  if not decoded_ok or type(decoded) ~= "table" then
    return nil, true, 0
  end

  -- Legacy v1: [1, dayBucket, accountAppliedDelta]. It is accepted only as
  -- migration input; every successful write persists the current envelope.
  if decoded[1] ~= nil then
    if #decoded ~= 3
      or not valid_account_day_integer(decoded[1], 1, 1)
      or not valid_account_day_integer(decoded[2], 0, MAX_SAFE) then
      return nil, true, 0
    end
    local stored_bucket = decoded[2]
    if stored_bucket > current_bucket then
      return nil, true, 0
    end
    if stored_bucket < current_bucket then
      return new_account_day_state(current_bucket), false, 0
    end
    if not valid_account_day_integer(decoded[3], 0, ACCOUNT_MAX_APPLIED) then
      return nil, true, 0
    end
    return new_account_day_state(current_bucket, decoded[3]), false, 0
  end

  if decoded.schemaVersion ~= ACCOUNT_DAY_SCHEMA_VERSION
    or type(decoded.data) ~= "table" then
    return nil, true, 0
  end
  local data = decoded.data
  local stored_bucket = data.dayBucket
  if not valid_account_day_integer(stored_bucket, 0, MAX_SAFE)
    or stored_bucket > current_bucket then
    return nil, true, 0
  end
  if stored_bucket < current_bucket then
    return new_account_day_state(current_bucket), false, 0
  end
  if account_day_table_size(decoded) ~= 2
    or account_day_table_size(data) ~= 3
    or not valid_account_day_integer(data.accountAppliedDelta, 0, ACCOUNT_MAX_APPLIED)
    or type(data.characterAppliedDeltas) ~= "table" then
    return nil, true, 0
  end

  local character_count = 0
  local character_total = 0
  for character_id, applied_delta in pairs(data.characterAppliedDeltas) do
    if canonical_integer_text(character_id, 1, MAX_SAFE) == nil
      or not valid_account_day_integer(applied_delta, 1, CHARACTER_MAX_APPLIED) then
      return nil, true, 0
    end
    character_count = character_count + 1
    character_total = character_total + applied_delta
    if character_count > ACCOUNT_DAY_MAX_CHARACTER_ENTRIES
      or character_total > data.accountAppliedDelta then
      return nil, true, 0
    end
  end
  return decoded, false, character_count
end

local function account_applied_delta(account)
  return account.data.accountAppliedDelta
end

local function character_applied_delta(account, character_id)
  return account.data.characterAppliedDeltas[character_id] or 0
end
