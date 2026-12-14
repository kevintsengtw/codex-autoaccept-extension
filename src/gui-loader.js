const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL, fileURLToPath} = require('node:url');
const {registerHooks} = require('node:module');
const patcher = require('./patcher');

const sameUrl = (a, b) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;

function matchesEntry(url, target) {
  if (sameUrl(url, pathToFileURL(target).href)) return true;
  try { return sameUrl(url, pathToFileURL(fs.realpathSync(target)).href); }
  catch { return false; }
}

function createGuiLoader(runtime, getCodex, canLoad) {
  if (typeof registerHooks !== 'function') return undefined;
  let failure;
  const hook = registerHooks({
    load(url, context, nextLoad) {
      const loaded = nextLoad(url, context);
      if (!url.startsWith('file:') || !url.endsWith('/out/extension.js')) return loaded;
      const ext = getCodex();
      if (!ext || ext.packageJSON.main !== './out/extension.js') return loaded;
      const root = ext.extensionPath;
      const target = path.join(root, 'out', 'extension.js');
      if (!matchesEntry(url, target)) return loaded;
      try {
        if (!canLoad() || (loaded.format && loaded.format !== 'commonjs')) return loaded;
        const source = loaded.source == null ? fs.readFileSync(fileURLToPath(url), 'utf8')
          : typeof loaded.source === 'string' ? loaded.source : new TextDecoder('utf-8', {fatal: true}).decode(loaded.source);
        const updated = patcher.sourceForLoad(root, source, runtime);
        failure = undefined;
        return {...loaded, source: updated};
      } catch (error) {
        failure = {root, version: ext.packageJSON.version, error};
        return loaded;
      }
    }
  });
  const getError = ext => failure?.root === ext?.extensionPath && failure?.version === ext?.packageJSON.version ? failure?.error : undefined;
  return {
    getError,
    loadedState(root) {
      const state = patcher.loadedState(root, runtime);
      if (state === 'stale' && patcher.loadedState(root) === 'ready' &&
        patcher.hasCurrentDiskRuntime(root, runtime)) return 'ready';
      return state;
    },
    dispose: () => hook.deregister()
  };
}

module.exports = {createGuiLoader};
