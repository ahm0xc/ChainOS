// Items are measured before they are removed, so a reply too large to read can never lose data.
export const popScript = `
local items = {}
local size = 0
local index = 0
if ARGV[3] == 'RPOP' then index = -1 end
for _ = 1, tonumber(ARGV[1]) do
  local item = redis.call('LINDEX', KEYS[1], index)
  if not item then break end
  size = size + string.len(item)
  if size > tonumber(ARGV[2]) then
    if #items == 0 then return redis.error_reply('ITEMTOOBIG') end
    break
  end
  redis.call(ARGV[3], KEYS[1])
  items[#items + 1] = item
end
return items
`.trim();

// Each trigger has its own holding list (KEYS[2]) and batch ID (KEYS[3]), so triggers on one list
// never hand out each other's items. Taken items wait there until the next check reports the batch
// as saved, and a batch that was never saved is handed out again. KEYS[4] records when each trigger
// last checked.
export const takeScript = `
redis.call('HSET', KEYS[4], ARGV[6], ARGV[7])
local batch = redis.call('GET', KEYS[3])
if batch and batch == ARGV[4] then
  redis.call('DEL', KEYS[2], KEYS[3])
  batch = false
end
local count = tonumber(ARGV[1])
if batch or redis.call('LLEN', KEYS[2]) > 0 then
  local back = 'RPUSH'
  if ARGV[3] == 'LPOP' then back = 'LPUSH' end
  while redis.call('LLEN', KEYS[2]) > count do
    redis.call(back, KEYS[1], redis.call('RPOP', KEYS[2]))
  end
  redis.call('SET', KEYS[3], ARGV[5])
  return {ARGV[5], redis.call('LRANGE', KEYS[2], 0, -1)}
end
local items = {}
local size = 0
local index = 0
if ARGV[3] == 'RPOP' then index = -1 end
for _ = 1, count do
  local item = redis.call('LINDEX', KEYS[1], index)
  if not item then break end
  size = size + string.len(item)
  if size > tonumber(ARGV[2]) then
    if #items == 0 then return redis.error_reply('ITEMTOOBIG') end
    break
  end
  redis.call(ARGV[3], KEYS[1])
  redis.call('RPUSH', KEYS[2], item)
  items[#items + 1] = item
end
if #items == 0 then return {'', items} end
redis.call('SET', KEYS[3], ARGV[5])
return {ARGV[5], items}
`.trim();

// A trigger that stopped checking, because it was turned off, changed or removed, puts its waiting
// items back in the list. A batch it already saved is dropped instead.
export const reclaimScript = `
local seen = redis.call('HGET', KEYS[4], ARGV[1])
if seen and tonumber(seen) > tonumber(ARGV[2]) then return 0 end
local batch = redis.call('GET', KEYS[3])
if batch and batch == ARGV[4] then redis.call('DEL', KEYS[2]) end
while redis.call('LLEN', KEYS[2]) > 0 do
  redis.call(ARGV[3], KEYS[1], redis.call('RPOP', KEYS[2]))
end
redis.call('DEL', KEYS[3])
redis.call('HDEL', KEYS[4], ARGV[1])
return 1
`.trim();

export const nextStreamIdScript = `
local entries = redis.call('XRANGE', KEYS[1], ARGV[1], '+', 'COUNT', 1)
if entries[1] then return entries[1][1] end
return false
`.trim();

export const lastStreamIdScript = `
local entries = redis.call('XREVRANGE', KEYS[1], '+', '-', 'COUNT', 1)
if entries[1] then return entries[1][1] end
return false
`.trim();
