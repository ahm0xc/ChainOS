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

// Taken items wait in a holding list (KEYS[2]) under a batch ID (KEYS[3]) until the next check
// reports that batch as saved. A batch that was never saved is handed out again instead of being lost.
export const takeScript = `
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
