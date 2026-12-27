const readme=require('./readme');
const terminal = 'chat.tools.terminal.autoApprove';
const edits = 'chat.tools.edits.autoApprove';
const groups = [terminal, edits];
const record = value => value && typeof value === 'object' && !Array.isArray(value);

// VS Code evaluates individual subcommands. Keep this opt-in group narrow.
const spectra = {
  label: 'Spectra 查詢與 PowerShell 清單',
  group: terminal,
  detail: '版本、清單、簡單 decisions 查詢、列出 docs 下的資料夾內容與篩選結果',
  keys: [
    /^spectra +(?:--version|list)$/i,
    /^spectra +decisions +(?:"[a-z0-9][a-z0-9 ._-]{0,79}"|'[a-z0-9][a-z0-9 ._-]{0,79}'|[a-z0-9][a-z0-9._-]{0,79}) +--json$/i,
    /^Select-Object +-First +[1-9][0-9]{0,2}$/i,
    /^Get-ChildItem +docs[\\/]spectra[\\/]changes[\\/][a-z0-9][a-z0-9_-]* +-Recurse$/i,
    /^(?:%|ForEach-Object|Select-Object(?: +-ExpandProperty)?) +FullName$/i
  ].map(re => '/' + re.source.slice(0, -1) + ' *$/i')
};

// Keep the invocation operator tied to the specific executable. An arbitrary
// variable such as & $s can refer to a completely different program.
const direct = {
  label: 'Spectra 固定路徑查詢（Windows）',
  group: terminal,
  detail: String.raw`只適用於 & "$env:LOCALAPPDATA\Spectra\spectra.exe" 加上版本、清單或簡單 decisions 查詢`,
  keys: spectra.keys.slice(0, 2).map(key => key.replace('/^spectra', () =>
    String.raw`/^& +"\$env:LOCALAPPDATA\\Spectra\\spectra\.exe"`))
};

function candidates(commands = [], files = []) {
  if (!Array.isArray(commands) || !Array.isArray(files) ||
    commands.some(x => typeof x !== 'string' || x.length > 150 ||
      !/^(?:npm run [a-zA-Z0-9][\w:-]*|dotnet (?:test|build)(?: [\w.-]+)*)$/.test(x)) ||
    files.some(x => typeof x !== 'string' || !/^[a-zA-Z0-9][\w.-]{0,100}\.(cs|csproj|ts|js|md|txt)$/.test(x))) {
    throw Error('自訂命令或檔名格式有誤，請檢查使用者設定 copilotAutoAccept。');
  }
  const simple = [
    ...new Set(['dotnet --version','dotnet --info','node --version','npm --version',
      'dotnet build','dotnet test','dotnet test --no-restore','npm test','npm run lint','npm run build', ...commands])
  ].map(label => ({label, group: terminal, key: '/^' + label.replaceAll('.', '\\.') + '$/'}));
  return [...simple, spectra, direct]
    .concat([...new Set(['copilot-autoaccept-test.txt', ...files])].map(name =>
      ({label: '**/' + name, group: edits, key: '**/' + name})));
}

function blockers(env, group) {
  const reasons = [];
  if (!env.trusted || !env.local) reasons.push('需要信任的本機資料夾');
  if (env.get('chat.disableAIFeatures') === true || env.get('chat.agent.enabled') !== true) reasons.push('AI 或 Agent 未啟用');
  if (env.get('chat.tools.global.autoApprove') !== false) reasons.push('全域核准已開啟或狀態不明');
  if (group === terminal && env.get('chat.tools.terminal.enableAutoApprove') !== true) reasons.push('終端機自動核准關閉或不支援');
  if (Object.values(env.get('chat.tools.eligibleForAutoApproval') || {}).includes(false)) reasons.push('偵測到工具核准限制，這個測試版暫停新增規則');
  if (!record(env.get(group))) reasons.push('此版本缺少設定或格式有誤');
  return reasons;
}

function plan(env, selected) {
  const entries = [];
  for (const group of groups) {
    const keys = selected.filter(item => item.group === group).flatMap(item => item.keys || [item.key]);
    if (!keys.length) continue;
    const reasons = blockers(env, group);
    if (reasons.length) throw Error(reasons.join('、'));
    const original = env.read(group);
    if ((original !== undefined && !record(original)) ||
      keys.some(key => Object.hasOwn(original || {}, key) || Object.hasOwn(env.get(group), key))) {
      throw Error('所選規則與現有設定重複或衝突，請保留原設定並改選其他項目。');
    }
    entries.push({group, keys, absent: original === undefined});
  }
  if (!entries.length) throw Error('尚未選取規則。');
  return entries;
}

// Record only added keys. Never restore an old copy over newer user changes.
async function change(env, entries, enable, attempted = []) {
  let changed = 0;
  for (const entry of entries) {
    const {group, keys, absent} = entry;
    if (!groups.includes(group) || !Array.isArray(keys)) throw Error('規則紀錄異常。');
    const original = env.read(group);
    if (original !== undefined && !record(original)) throw Error('現有設定格式有誤，已停止寫入。');
    const next = {...original};
    if (enable) {
      plan(env, keys.map(key => ({group, key})));
      for (const key of keys) next[key] = key===readme.key ? readme.value : true;
    } else {
      for (const key of keys) if (readme.matchesRule(key,next[key])) delete next[key];
      if (Object.keys(next).length === Object.keys(original || {}).length) continue;
    }
    if (enable) attempted.push(entry);
    await env.write(group, absent && !Object.keys(next).length ? undefined : next);
    if (keys.some(key => readme.matchesRule(key,env.read(group)?.[key]) !== enable ||
        (enable && !readme.matchesRule(key,env.get(group)?.[key])))) throw Error('設定讀回結果不符，請檢查政策及設定。');
    changed++;
  }
  return changed;
}
module.exports = {terminal, edits, candidates, blockers, plan, change};
