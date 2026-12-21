const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');
const LEGACY_MARKER = '/* codex-autoaccept:v1 */';
const MARKER = '/* codex-autoaccept:v2 */';
const HELPER = 'codex-autoaccept-runtime.cjs';
// Verify the guard and dispatch, and keep the user-input replay branch ahead of the integration.
const REQUEST_ROUTE = new RegExp([
  String.raw`(?<before>if\(this\.isMcpRequestMessage\((?<request>[\w$]+)\)\)\{`,
  String.raw`(?:let (?<pending>[\w$]+)=this\.submittedInputs\.get\(\k<request>\.id\);if\(\k<request>\.method==="item/tool/requestUserInput"&&\k<pending>!=null\)return \k<pending>\.replay=\k<request>,\{routeKind:"request_replay",method:\k<request>\.method\};)?`,
  String.raw`(?:this\.[\w$]+\.observeServerRequest\(\k<request>\)[,;])*?)`,
  String.raw`for\(let\[,(?<provider>[\w$]+)\]of this\.providers\)\k<provider>\.onRequest\?\.\(\k<request>\);return\{routeKind:"request",method:\k<request>\.method\}\}`
].join(''), 'g');
const RESPONSE_SENDER = /\bsendResponse\(([\w$]+),([\w$]+)\)\{this\.[\w$]+\.observeClientResponse\(\{id:\1,result:\2\}\)/;
const REPLAY_RESPONSE_SENDER = /\bsendResponse\(([\w$]+),([\w$]+)\)\{if\(this\.[\w$]+\.observeClientResponse\(\{id:\1,result:\2\}\),this\.[\w$]+\.stopTrackingRequest\(\1\),!\("answers"in \2\)\)\{this\.sendMessage\(\{id:\1,result:\2\}\);return\}/;
const hash = s => crypto.createHash('sha256').update(s).digest('hex');
function files(root) {
  const file = path.join(root, 'out/extension.js');
  return {file, backup: file + '.codex-autoaccept-original', meta: file + '.codex-autoaccept.json', helper: path.join(root, 'out', HELPER)};
}
function paths(root, expectedVersion) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  if (pkg.publisher !== 'openai' || pkg.name !== 'chatgpt' || pkg.main !== './out/extension.js') throw Error('Unsupported Codex extension layout.');
  if (expectedVersion != null && pkg.version !== expectedVersion) throw new Error('Codex version changed during repair.', {cause: {code: 'EBUSY'}});
  return files(root);
}
function hasMarker(source) {
  return source.includes(MARKER) || source.includes(LEGACY_MARKER);
}
function patchedSource(source, runtime = './' + HELPER) {
  const routes = Array.from(source.matchAll(REQUEST_ROUTE));
  if (hasMarker(source) || routes.length !== 1 || (!RESPONSE_SENDER.test(source) && !REPLAY_RESPONSE_SENDER.test(source))) {
    throw Error('Unsupported or already modified Codex bundle. No patch applied.');
  }
  const route = routes[0];
  const {before, request} = route.groups;
  const index = route.index + before.length;
  const specifier = JSON.stringify(runtime);
  const inject = `${MARKER}try{let __caa=require(${specifier}).decide(${request});if(__caa){this.sendResponse(${request}.id,__caa);return{routeKind:"request",method:${request}.method}}}catch{};`;
  // Record execution of this bundle in the current extension host, independently of disk state.
  const announce = `\n;try{require(${specifier}).markLoaded(__filename)}catch{};\n`;
  const updated = source.slice(0, index) + inject + source.slice(index) + announce;
  new vm.Script(updated); // Parse before writing anything.
  return updated;
}
function sourceForLoad(root, source, runtime) {
  const p = paths(root);
  if (hasMarker(source)) {
    const meta = JSON.parse(fs.readFileSync(p.meta, 'utf8'));
    const original = fs.readFileSync(p.backup, 'utf8');
    const sourceHash = hash(source);
    if ((sourceHash !== meta.patched && sourceHash !== meta.previousPatched) || hash(original) !== meta.original) {
      throw Error('Legacy Codex patch or backup changed; refusing to integrate it.');
    }
    source = original;
  }
  return patchedSource(source, runtime);
}
function atomicWrite(file, data, validate) {
  const tmp = file + '.tmp-' + crypto.randomUUID();
  try {
    fs.writeFileSync(tmp, data, {mode: fs.existsSync(file) ? fs.statSync(file).mode : 0o600});
    validate?.();
    fs.renameSync(tmp, file);
  }
  finally { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); }
}
function install(root, runtime, expectedVersion) {
  const p = paths(root, expectedVersion);
  const source = fs.readFileSync(p.file, 'utf8');
  const sourceHash = hash(source);
  const hasBackup = fs.existsSync(p.backup);
  const meta = fs.existsSync(p.meta) ? JSON.parse(fs.readFileSync(p.meta, 'utf8')) : null;
  const original = hasBackup ? fs.readFileSync(p.backup, 'utf8') : source;
  const originalHash = hash(original);
  const knownPatch = hasBackup && meta && (sourceHash === meta.patched || sourceHash === meta.previousPatched);
  if ((meta && (!hasBackup || meta.original !== originalHash)) || (hasBackup && sourceHash !== originalHash && !knownPatch)) {
    throw Error('Patched bundle or backup changed; refusing to overwrite.');
  }
  const helper = fs.readFileSync(runtime);
  const validate = () => {
    paths(root, expectedVersion);
    if (fs.readFileSync(p.file, 'utf8') !== source) throw new Error('Codex bundle changed during repair.', {cause: {code: 'EBUSY'}});
  };
  if (source.includes(MARKER) && knownPatch) {
    if (fs.existsSync(p.helper) && fs.readFileSync(p.helper).equals(helper)) return 'already installed';
    new vm.Script(helper.toString());
    atomicWrite(p.helper, helper, validate);
    return 'runtime updated';
  }
  const updated = patchedSource(original);
  new vm.Script(helper.toString());
  validate();
  if (!hasBackup) fs.writeFileSync(p.backup, original, {flag: 'wx', mode: fs.statSync(p.file).mode});
  try {
    atomicWrite(p.helper, helper);
    // Permit the verified old copy during the atomic replacement and after an interrupted upgrade.
    atomicWrite(p.meta, JSON.stringify({original: originalHash, patched: hash(updated), previousPatched: knownPatch ? sourceHash : undefined}));
    atomicWrite(p.file, updated, validate);
  } catch (err) {
    // The original bundle is written last; preserve backup for recovery on any failure.
    throw new Error(`Install failed; original backup retained: ${err.message}`, {cause: err});
  }
  return 'installed';
}
function restore(root) {
  const p = paths(root);
  if (!fs.existsSync(p.meta) && !fs.existsSync(p.backup)) return 'not installed';
  const source = fs.readFileSync(p.file), backup = fs.readFileSync(p.backup);
  if (hash(source) !== hash(backup)) {
    const m = JSON.parse(fs.readFileSync(p.meta, 'utf8'));
    const sourceHash = hash(source);
    if ((sourceHash !== m.patched && sourceHash !== m.previousPatched) || hash(backup) !== m.original) throw Error('Bundle or backup changed; refusing unsafe restore.');
    atomicWrite(p.file, backup);
  }
  for (const f of [p.meta, p.backup, p.helper]) if (fs.existsSync(f)) fs.unlinkSync(f);
  return 'restored';
}
function fingerprint(root) {
  return Object.values(files(root)).map(file => {
    const stat = fs.statSync(file, {throwIfNoEntry: false});
    return stat ? `${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}` : '';
  }).join('|');
}
function loadedState(root, runtime) {
  const {file, helper} = files(root);
  const entry = fs.existsSync(file) ? fs.realpathSync(file) : file;
  const runtimeFile = runtime ?? helper;
  const cachedHelper = fs.existsSync(runtimeFile) ? require.cache[fs.realpathSync(runtimeFile)] : undefined;
  if (cachedHelper?.exports?.loadedFrom?.() === entry) return 'ready';
  return require.cache[entry] ? 'stale' : 'not loaded';
}
function hasCurrentDiskRuntime(root, runtime) {
  const {helper} = files(root);
  return fs.existsSync(helper) && fs.readFileSync(helper).equals(fs.readFileSync(runtime));
}
module.exports = {install, restore, patchedSource, sourceForLoad, fingerprint, loadedState, hasCurrentDiskRuntime, MARKER};
