const assert = require('node:assert/strict');
const {spawn, spawnSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const patcher = require('../../src/patcher');

const root = path.resolve(__dirname, '../..');
const runtime = path.join(root, 'dist/gui-runtime.js');
const manifest = require('../../package.json');
const marketplace = 'https://marketplace.visualstudio.com/_apis/public/gallery';
const localTarget = `${process.platform}-${process.arch}`;
const windowsTarget = 'win32-x64';
const targets = [localTarget, windowsTarget];
const stateDir = path.join(root, '.compatibility');
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const writeJson = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
const entry = codex => path.join(codex, 'out/extension.js');
const emit = data => console.log(JSON.stringify(data));
class MonitorError extends Error {}

function checkCommand(command, args, options = {}) {
  const result = spawnSync(command, args, {encoding: 'utf8', timeout: 60000, ...options});
  if (result.status !== 0) throw Error(result.error?.message || result.stderr?.trim() || `${command} exited ${result.status}`);
  return result.stdout;
}

function build() {
  checkCommand(process.execPath, ['build.js'], {cwd: root});
}

function catalog() {
  // IncludeVersions | IncludeVersionProperties | IncludeAssetUri.
  const query = {filters: [{criteria: [{filterType: 7, value: 'openai.chatgpt'}], pageNumber: 1, pageSize: 1}], flags: 145};
  const raw = checkCommand('curl', [
    '-fsSL', '--compressed', '--max-time', '50',
    '-H', 'Accept: application/json;api-version=7.2-preview.1',
    '-H', 'Content-Type: application/json', '--data', JSON.stringify(query), marketplace + '/extensionquery'
  ], {maxBuffer: 32 * 1024 * 1024});
  const listing = JSON.parse(raw).results[0].extensions[0];
  assert.equal(listing.publisher.publisherName + '.' + listing.extensionName, 'openai.chatgpt');
  const versions = listing.versions.filter(item =>
    targets.includes(item.targetPlatform) && /^\d+\.\d+\.\d+$/.test(item.version) &&
    !item.properties?.some(prop => prop.key === 'Microsoft.VisualStudio.Code.PreRelease' && prop.value === 'true')
  ).sort((a, b) => Date.parse(b.lastUpdated) - Date.parse(a.lastUpdated));
  for (const target of targets) assert(versions.some(item => item.targetPlatform === target), 'No stable Codex builds for ' + target);
  return versions;
}

function exitCode(child) {
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
}

async function extractPackage(dir, version, target) {
  const url = `${marketplace}/publishers/openai/vsextensions/chatgpt/${version}/vspackage?targetPlatform=${target}`;
  const download = spawn('curl', ['-fsSL', '--compressed', '--max-time', '90', url]);
  // BSD tar stops after these entries, so the large platform binaries are never installed.
  const extract = spawn(process.env.CAA_BSDTAR || 'tar', [
    '-qxf', '-', '-C', dir, 'extension/package.json', 'extension/out/extension.js'
  ]);
  let errors = '';
  for (const stream of [download.stderr, extract.stderr]) stream.on('data', data => { errors += data; });
  extract.stdin.on('error', error => {
    if (error.code !== 'EPIPE') errors += error.message;
  });
  download.stdout.pipe(extract.stdin);
  extract.once('close', () => download.stdout.destroy());
  const [downloadCode, extractCode] = await Promise.all([exitCode(download), exitCode(extract)]);
  const codex = path.join(dir, 'extension');
  if (downloadCode === 0 && fs.existsSync(path.join(codex, 'package.json')) && !fs.existsSync(entry(codex))) return codex;
  if (extractCode !== 0 || ![0, 23, 56].includes(downloadCode)) {
    throw Error(`VSIX download/extraction failed (curl ${downloadCode}, tar ${extractCode}): ${errors.trim()}`);
  }
  return codex;
}

function installToCopy(codex, version) {
  const original = fs.readFileSync(entry(codex));
  assert.equal(patcher.install(codex, runtime, version), 'installed');
  assert.equal(patcher.install(codex, runtime, version), 'already installed');
  assert(!fs.readFileSync(entry(codex)).equals(original), 'Disk repair left the bundle unchanged');
  return original;
}

function restoreCopy(codex, original) {
  assert.equal(patcher.restore(codex), 'restored');
  assert(fs.readFileSync(entry(codex)).equals(original), 'Disk restore changed the original bundle');
}

function copyCodex(from, to) {
  fs.mkdirSync(path.dirname(entry(to)), {recursive: true});
  fs.copyFileSync(path.join(from, 'package.json'), path.join(to, 'package.json'));
  fs.copyFileSync(entry(from), entry(to));
}

async function runHost(dir, source, version, mode) {
  fs.mkdirSync(dir);
  const extensions = path.join(dir, 'extensions');
  const codex = path.join(extensions, `openai.chatgpt-${version}`);
  const autoAccept = path.join(extensions, `local-tools.codex-autoaccept-${manifest.version}`);
  const user = path.join(dir, 'user');
  const workspace = path.join(dir, 'workspace');
  const codexHome = path.join(dir, 'codex-home');
  const mock = path.join(dir, 'mock-codex');
  const runner = path.join(dir, 'runner.cjs');
  const result = path.join(dir, 'result.json');
  copyCodex(source, codex);
  fs.mkdirSync(autoAccept);
  fs.cpSync(path.join(root, 'dist'), path.join(autoAccept, 'dist'), {recursive: true});
  // Force Codex to load first in the repaired case so the test proves the on-disk path works.
  const testManifest = mode === 'disk' ? {...manifest, extensionDependencies: ['openai.chatgpt']} : manifest;
  writeJson(path.join(autoAccept, 'package.json'), testManifest);
  writeJson(path.join(extensions, 'extensions.json'), [
    ['openai.chatgpt', version, codex], ['local-tools.codex-autoaccept', manifest.version, autoAccept]
  ].map(([id, version, dir]) => ({identifier: {id}, version, relativeLocation: path.basename(dir),
    location: {$mid: 1, path: dir, fsPath: dir, scheme: 'file'}})));
  for (const folder of [path.join(user, 'User'), workspace, codexHome]) fs.mkdirSync(folder, {recursive: true});
  fs.writeFileSync(mock, '#!' + process.execPath + '\n' + fs.readFileSync(path.join(__dirname, 'compatibility-mock.cjs'), 'utf8'), {mode: 0o700});
  fs.copyFileSync(path.join(__dirname, 'compatibility-host.cjs'), runner);
  writeJson(path.join(dir, 'case.json'), {mode, codexVersion: version, autoAcceptVersion: manifest.version});
  writeJson(path.join(user, 'User/settings.json'), {
    'security.workspace.trust.enabled': false, 'extensions.autoUpdate': 'off', 'extensions.autoCheckUpdates': false,
    'telemetry.telemetryLevel': 'off', 'chatgpt.cliExecutable': mock, 'chatgpt.openOnStartup': false,
    'codexAutoAccept.enabled': true, 'codexAutoAccept.autoRepairGui': false
  });
  const original = mode === 'disk' ? installToCopy(codex, version) : undefined;
  fs.copyFileSync(entry(codex), path.join(dir, 'expected-source.js'));

  const env = {...process.env, CODEX_HOME: codexHome};
  delete env.VSCODE_IPC_HOOK_CLI;
  const args = ['--new-window', '--verbose', '--disable-updates', '--skip-welcome', '--skip-release-notes',
    '--user-data-dir', user, '--extensions-dir', extensions, '--extensionDevelopmentPath=' + autoAccept,
    '--extensionTestsPath=' + runner, workspace];
  const child = spawn(process.env.CAA_CODE || 'code', args, {env, detached: true, stdio: ['ignore', 'pipe', 'pipe']});
  let output = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', data => { output = (output + data).slice(-100000); });
  }
  const timeout = setTimeout(() => {
    try { process.kill(-child.pid, 'SIGKILL'); } catch {}
  }, 90000);
  let status;
  try { status = await exitCode(child); }
  catch (error) { throw new MonitorError(error.message, {cause: error}); }
  finally { clearTimeout(timeout); }
  if (!fs.existsSync(result)) {
    const log = path.join(stateDir, `vscode-${version}-${mode}.log`);
    fs.writeFileSync(log, output);
    throw new MonitorError(`VS Code test host did not return a result (exit ${status}). Log: ${log}`);
  }
  const observed = readJson(result);
  assert(observed.ok && status === 0, observed.error || `VS Code test exit ${status}`);
  if (original) restoreCopy(codex, original);
  return observed.vscode;
}

async function verify(dir, codex, target, version) {
  const installed = readJson(path.join(codex, 'package.json'));
  assert.equal(installed.publisher + '.' + installed.name, 'openai.chatgpt');
  assert.match(installed.version, /^\d+\.\d+\.\d+$/);
  const result = {target, host: localTarget, codex: installed.version, marketplace: version, autoAccept: manifest.version, checks: {}};
  const run = async (name, test) => {
    try { result.checks[name] = {status: 'pass', ...(await test())}; }
    catch (error) {
      const status = error instanceof MonitorError ? 'monitor-error' : 'fail';
      result.checks[name] = {status, error: error.message};
    }
  };
  await run('autoAccept', async () => ({vscode: await runHost(path.join(dir, 'memory'), codex, installed.version, 'memory')}));
  await run('repairAndReload', async () => ({vscode: await runHost(path.join(dir, 'disk'), codex, installed.version, 'disk')}));
  const statuses = Object.values(result.checks).map(check => check.status);
  result.status = ['monitor-error', 'fail', 'pass'].find(status => statuses.includes(status));
  return result;
}

async function poll() {
  const entries = catalog();
  const stateFile = path.join(stateDir, 'marketplace.json');
  const state = fs.existsSync(stateFile) ? readJson(stateFile) : {};
  const pending = entries.filter(item => !Object.hasOwn(state, item.targetPlatform + '/' + item.version));
  if (!pending.length) return emit({status: 'no-new-version'});
  const save = () => {
    const next = stateFile + '.next';
    writeJson(next, state);
    fs.renameSync(next, stateFile);
  };
  build();
  if (!Object.keys(state).length) {
    for (const target of targets) {
      for (const item of pending.filter(item => item.targetPlatform === target).slice(1)) {
        state[target + '/' + item.version] = {status: 'before-baseline'};
      }
    }
    save();
  }
  for (const item of pending) {
    const {targetPlatform: target, version} = item;
    const key = target + '/' + version;
    if (Object.hasOwn(state, key)) continue;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'caa-compat-'));
    try {
      const codex = await extractPackage(dir, version, target);
      const result = await verify(dir, codex, target, version);
      if (result.status !== 'monitor-error') {
        state[key] = result;
        save();
      }
      emit(result);
      if (result.status === 'fail') process.exitCode = 1;
      if (result.status === 'monitor-error') process.exitCode ||= 2;
    } catch (error) {
      // Leave the version pending if the package could not be acquired or read.
      emit({status: 'monitor-error', target, marketplace: version, error: error.message});
      process.exitCode ||= 2;
    } finally { fs.rmSync(dir, {recursive: true, force: true}); }
  }
}

async function main() {
  if (process.platform !== 'darwin') throw Error('This compatibility runner requires a macOS VS Code host.');
  fs.mkdirSync(stateDir, {recursive: true});
  const lock = path.join(stateDir, 'run.lock');
  checkCommand('/usr/bin/shlock', ['-p', String(process.pid), '-f', lock]);
  try {
    if (process.argv.length === 2) {
      await poll();
      return;
    }
    assert.equal(process.argv.length, 3, 'Usage: npm run test:compatibility -- [path-to-pristine-Codex-extension]');
    build();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'caa-compat-'));
    try {
      const result = await verify(dir, path.resolve(process.argv[2]), localTarget);
      emit(result);
      if (result.status !== 'pass') process.exitCode = result.status === 'fail' ? 1 : 2;
    } finally { fs.rmSync(dir, {recursive: true, force: true}); }
  } finally { fs.unlinkSync(lock); }
}

main().catch(error => {
  emit({status: 'monitor-error', error: error.message});
  process.exitCode = 2;
});
