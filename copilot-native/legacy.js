const fs = require('node:fs/promises');
const path = require('node:path');
const groups = new Set(['chat.tools.terminal.autoApprove', 'chat.tools.edits.autoApprove']);
const isRecordedApproval = value => value === true ||
  (value?.approve === true && value.matchCommandLine === true && Object.keys(value).length === 2);

// Older versions recorded the keys they added. Preserve all other settings and overrides.
async function removeLegacyRules(directory, configuration, globalTarget) {
  const record = path.join(directory, 'managed-rules.json');
  let entries;
  try {
    entries = JSON.parse(await fs.readFile(record, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }

  if (!Array.isArray(entries) || entries.some(entry => !groups.has(entry?.group) ||
    !Array.isArray(entry.keys) || entry.keys.some(key => typeof key !== 'string'))) {
    throw new Error('舊版規則紀錄格式有誤。');
  }

  for (const {group, keys, absent} of entries) {
    const previous = configuration.inspect(group)?.globalValue;
    if (!previous || typeof previous !== 'object' || Array.isArray(previous)) continue;
    const updated = {...previous};
    const removed = keys.filter(key => Object.hasOwn(updated, key) && isRecordedApproval(updated[key]));
    if (!removed.length) continue;
    for (const key of removed) delete updated[key];
    await configuration.update(group, absent && !Object.keys(updated).length ? undefined : updated, globalTarget);
    const after = configuration.inspect(group)?.globalValue;
    if (removed.some(key => isRecordedApproval(after?.[key]))) throw new Error('無法移除先前安裝的查詢規則。');
  }
  await fs.unlink(record);
}

module.exports = {removeLegacyRules};
