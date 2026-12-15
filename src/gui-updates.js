const fs = require('node:fs');
const path = require('node:path');
const patcher = require('./patcher');

const RETRY_DELAY = 3000;
const TRANSIENT_ERRORS = new Set(['ENOENT', 'EEXIST', 'EACCES', 'EPERM', 'EBUSY']);
const CODEX_ID = 'openai.chatgpt';

function registryFor(extension, globalStoragePath) {
  const profile = globalStoragePath && path.resolve(globalStoragePath, '..', '..', 'extensions.json');
  return profile && fs.existsSync(profile) ? profile : path.join(path.dirname(extension.extensionPath), 'extensions.json');
}

function pendingCodexUpdate(extension, globalStoragePath) {
  const parent = path.dirname(extension.extensionPath);
  let entries;
  try { entries = JSON.parse(fs.readFileSync(registryFor(extension, globalStoragePath), 'utf8')); }
  catch { return; } // VS Code can replace the registry while it is being read.
  if (!Array.isArray(entries)) return;
  const codex = entries.filter(entry => typeof entry?.identifier?.id === 'string' &&
    entry.identifier.id.toLowerCase() === CODEX_ID);
  if (codex.length !== 1) return;
  const {relativeLocation: directory, version} = codex[0];
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version)) return;
  if (typeof directory !== 'string' || !/^[\w.-]+$/.test(directory)) return;
  const expectedName = CODEX_ID + '-' + version;
  if ((directory !== expectedName && !directory.startsWith(expectedName + '-')) ||
    directory === path.basename(extension.extensionPath)) return;
  const candidate = path.join(parent, directory);
  try {
    const root = fs.realpathSync(candidate);
    const canonicalParent = fs.realpathSync(parent);
    if (path.relative(canonicalParent, root) !== directory ||
      fs.realpathSync(path.join(root, 'out', 'extension.js')) !== path.join(root, 'out', 'extension.js')) return;
    return {root, version};
  } catch {} // The installed files may not be visible yet.
}

function createUpdateWatcher(globalStoragePath, onChange) {
  let registry;
  let watcher;
  function set(extension) {
    const next = extension && registryFor(extension, globalStoragePath);
    if (registry === next && watcher) return;
    watcher?.close();
    watcher = undefined;
    registry = next;
    if (!next || !fs.existsSync(next)) return;
    try {
      const opened = fs.watch(path.dirname(next), {persistent: false}, (_, name) => {
        if (name == null || name === path.basename(next)) onChange();
      });
      watcher = opened;
      opened.on('error', () => {
        opened.close();
        if (watcher === opened) watcher = undefined;
      });
    } catch {} // The existing health check still polls when file watching is unavailable.
  }
  return {set, dispose: () => set(undefined)};
}

function createGuiRepairs(runtime, log) {
  const previous = new Map();
  function prepare(root, version, manual = false) {
    const key = JSON.stringify([root, version]);
    const last = previous.get(key);
    let stamp;
    try {
      stamp = patcher.fingerprint(root);
      if (!manual && last && last.stamp === stamp && (!last.retryAt || Date.now() < last.retryAt)) return last.ready;
      const result = patcher.install(root, runtime, version);
      previous.set(key, {stamp: patcher.fingerprint(root), ready: true});
      log(`GUI disk repair ${result} for Codex ${version}.`);
      return true;
    } catch (error) {
      const sameFiles = last && last.stamp === stamp;
      const attempts = sameFiles ? (last.attempts ?? 0) + 1 : 1;
      const code = error.cause?.code ?? error.code;
      const retryAt = TRANSIENT_ERRORS.has(code) && attempts < 3 ? Date.now() + RETRY_DELAY : 0;
      previous.set(key, {stamp, ready: false, attempts, retryAt});
      if (manual || !sameFiles || attempts === 1) log(`GUI disk repair failed for Codex ${version}: ${error.message}`);
      if (manual) throw error;
      return false;
    }
  }
  return {prepare};
}

module.exports = {pendingCodexUpdate, createUpdateWatcher, createGuiRepairs};
