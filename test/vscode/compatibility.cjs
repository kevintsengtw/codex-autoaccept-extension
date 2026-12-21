const assert = require('node:assert/strict');
const {spawn, spawnSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const patcher = require('../../src/patcher');

const root = path.resolve(__dirname, '../..');
const runtime = path.join(root, 'dist/gui-runtime.js');
const manifest = require('../../package.json');
const marketplace = 'https://marketplace.visualstudio.com/_apis/public/gallery';
const localTarget = `${process.platform}-${process.arch}`;
const windowsTarget = 'win32-x64';
const windows = process.platform === 'win32';
const targets = [...new Set([localTarget, windowsTarget])];
const curl = windows ? 'curl.exe' : 'curl';
const tar = process.env.CAA_BSDTAR || (windows ? 'tar.exe' : 'tar');
const stateDir = path.join(root, '.compatibility');
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const writeJson = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
const entry = codex => path.join(codex, 'out/extension.js');
const temporaryDirectory = prefix => fs.mkdtempSync(path.join(
  fs.realpathSync.native(process.env.RUNNER_TEMP || os.tmpdir()), prefix
));
function emit(data) {
  console.log(JSON.stringify(data));
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '\n~~~json\n' + JSON.stringify(data, null, 2) + '\n~~~\n');
  }
}
class MonitorError extends Error {}

function checkCommand(command, args, options = {}) {
  const result = spawnSync(command, args, {encoding: 'utf8', timeout: 60000, ...options});
  if (result.status !== 0) throw Error(result.error?.message || result.stderr?.trim() || `${command} exited ${result.status}`);
  return result.stdout;
}

function build() {
  checkCommand(process.execPath, ['build.js'], {cwd: root});
}

function prepareHost() {
  if (!windows) return {code: process.env.CAA_CODE || 'code', dispose() {}};
  const dir = temporaryDirectory('caa-host-');
  const dispose = () => fs.rmSync(dir, {recursive: true, force: true, maxRetries: 5});
  try {
    let code = process.env.CAA_CODE;
    if (!code) {
      const archive = path.join(dir, 'vscode.zip');
      checkCommand(curl, ['-fsSL', '--retry', '2', '--max-time', '120', '-o', archive,
        'https://update.code.visualstudio.com/latest/win32-x64-archive/stable'], {timeout: 150000});
      checkCommand(tar, ['-xf', archive, '-C', dir]);
      fs.unlinkSync(archive);
      code = path.join(dir, 'Code.exe');
    }
    const launcher = path.join(dir, 'mock-codex.exe');
    const compiler = path.join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
    checkCommand(compiler, ['/nologo', '/target:exe', '/out:' + launcher, path.join(__dirname, 'compatibility-mock-launcher.cs')]);
    return {code, launcher, dispose};
  } catch (error) {
    dispose();
    throw error;
  }
}

function catalog() {
  // IncludeVersions | IncludeVersionProperties | IncludeAssetUri.
  const query = {filters: [{criteria: [{filterType: 7, value: 'openai.chatgpt'}], pageNumber: 1, pageSize: 1}], flags: 145};
  const raw = checkCommand(curl, [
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
  const codex = path.join(dir, 'extension');
  const names = ['extension/package.json', 'extension/out/extension.js'];
  if (windows) {
    // Windows tar needs a seekable VSIX to find these entries reliably.
    const archive = path.join(dir, 'codex.vsix');
    checkCommand(curl, ['-fsSL', '--compressed', '--retry', '2', '--max-time', '150', '-o', archive, url], {timeout: 180000});
    const members = checkCommand(tar, ['-tf', archive], {
      maxBuffer: 32 * 1024 * 1024, timeout: 120000
    }).split(/\r?\n/);
    const selected = names.map(name => members.find(member => member.replaceAll('\\', '/').replace(/^\.\//, '') === name));
    if (!selected[0]) {
      throw Error('VSIX manifest is missing. Archive begins with: ' + members.slice(0, 8).join(', '));
    }
    checkCommand(tar, ['-xf', archive, '-C', dir, ...selected.filter(Boolean)]);
    fs.unlinkSync(archive);
    return codex;
  }
  const download = spawn(curl, ['-fsSL', '--compressed', '--max-time', '90', url]);
  // BSD tar stops after these entries, so the large platform binaries are never installed.
  const extract = spawn(tar, [
    '-qxf', '-', '-C', dir, ...names
  ]);
  let errors = '';
  for (const stream of [download.stderr, extract.stderr]) stream.on('data', data => { errors += data; });
  extract.stdin.on('error', error => {
    if (error.code !== 'EPIPE') errors += error.message;
  });
  download.stdout.pipe(extract.stdin);
  extract.once('close', () => download.stdout.destroy());
  const [downloadCode, extractCode] = await Promise.all([exitCode(download), exitCode(extract)]);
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

async function runHost(host, dir, source, version, mode) {
  fs.mkdirSync(dir);
  const extensions = path.join(dir, 'extensions');
  const codex = path.join(extensions, `openai.chatgpt-${version}`);
  const autoAccept = path.join(extensions, `local-tools.codex-autoaccept-${manifest.version}`);
  const user = path.join(dir, 'user');
  const workspace = path.join(dir, 'workspace');
  const codexHome = path.join(dir, 'codex-home');
  const mock = path.join(dir, windows ? 'mock-codex.exe' : 'mock-codex');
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
    location: {$mid: 1, path: decodeURIComponent(pathToFileURL(dir).pathname), fsPath: dir, scheme: 'file'}})));
  for (const folder of [path.join(user, 'User'), workspace, codexHome]) fs.mkdirSync(folder, {recursive: true});
  const mockScript = path.join(__dirname, 'compatibility-mock.cjs');
  if (windows) {
    fs.copyFileSync(host.launcher, mock);
    fs.copyFileSync(mockScript, path.join(dir, 'compatibility-mock.cjs'));
  } else {
    fs.writeFileSync(mock, '#!' + process.execPath + '\n' + fs.readFileSync(mockScript, 'utf8'), {mode: 0o700});
  }
  fs.copyFileSync(path.join(__dirname, 'compatibility-host.cjs'), runner);
  writeJson(path.join(dir, 'case.json'), {mode, codexVersion: version, autoAcceptVersion: manifest.version});
  writeJson(path.join(user, 'User/settings.json'), {
    'security.workspace.trust.enabled': false, 'extensions.autoUpdate': 'off', 'extensions.autoCheckUpdates': false,
    'telemetry.telemetryLevel': 'off', 'chatgpt.cliExecutable': mock, 'chatgpt.openOnStartup': false,
    'chatgpt.runCodexInWindowsSubsystemForLinux': false,
    'codexAutoAccept.enabled': true, 'codexAutoAccept.autoRepairGui': false
  });
  const original = mode === 'disk' ? installToCopy(codex, version) : undefined;
  fs.copyFileSync(entry(codex), path.join(dir, 'expected-source.js'));

  const env = {...process.env, CODEX_HOME: codexHome};
  delete env.VSCODE_IPC_HOOK_CLI;
  delete env.ELECTRON_RUN_AS_NODE;
  if (windows) env.CAA_MOCK_NODE = process.execPath;
  const args = ['--new-window', '--verbose', '--disable-updates', '--skip-welcome', '--skip-release-notes',
    '--user-data-dir', user, '--extensions-dir', extensions, '--extensionDevelopmentPath=' + autoAccept,
    '--extensionTestsPath=' + runner, workspace];
  if (windows) args.unshift('--disable-gpu');
  const child = spawn(host.code, args, {env, detached: !windows, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']});
  let output = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', data => { output = (output + data).slice(-100000); });
  }
  const timeout = setTimeout(() => {
    if (windows && child.pid) {
      spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {windowsHide: true, timeout: 10000});
    } else {
      try { process.kill(-child.pid, 'SIGKILL'); } catch {}
    }
  }, 120000);
  let status;
  try { status = await exitCode(child); }
  catch (error) { throw new MonitorError(error.message, {cause: error}); }
  finally { clearTimeout(timeout); }
  const observed = fs.existsSync(result) ? readJson(result) : undefined;
  if (!observed || !observed.ok || status !== 0) {
    const log = path.join(stateDir, `vscode-${version}-${mode}.log`);
    const logRoot = path.join(user, 'logs');
    const hostLogs = fs.existsSync(logRoot) ? fs.readdirSync(logRoot, {recursive: true}).filter(file =>
      /(?:^|[\\/])exthost\.log$|codex.autoaccept.*\.log$/i.test(file)) : [];
    const contents = hostLogs.map(file => '\n' + file + '\n' + fs.readFileSync(path.join(logRoot, file), 'utf8').slice(-20000));
    fs.writeFileSync(log, output + contents.join(''));
    if (!observed || observed.ok) {
      throw new MonitorError(`VS Code test host exited with status ${status}. Log: ${log}`);
    }
    throw Error(observed.error);
  }
  if (original) restoreCopy(codex, original);
  return observed.vscode;
}

async function verify(host, dir, codex, target, version) {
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
  await run('autoAccept', async () => ({vscode: await runHost(host, path.join(dir, 'memory'), codex, installed.version, 'memory')}));
  await run('repairAndReload', async () => ({vscode: await runHost(host, path.join(dir, 'disk'), codex, installed.version, 'disk')}));
  const statuses = Object.values(result.checks).map(check => check.status);
  result.status = ['monitor-error', 'fail', 'pass'].find(status => statuses.includes(status));
  return result;
}

async function poll() {
  const entries = catalog();
  const stateFile = path.join(stateDir, 'marketplace.json');
  const state = fs.existsSync(stateFile) ? readJson(stateFile) : {};
  const keyFor = item => item.targetPlatform + '/' + item.version;
  const retest = process.env.CAA_RETEST_LATEST === 'true'
    ? targets.map(target => keyFor(entries.find(item => item.targetPlatform === target)))
    : [];
  const pending = entries.filter(item => !Object.hasOwn(state, keyFor(item)) || retest.includes(keyFor(item)));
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
  const host = prepareHost();
  try {
    await pollPending(host, pending, state, save, retest);
  } finally { host.dispose(); }
}

async function pollPending(host, pending, state, save, retest) {
  for (const item of pending) {
    const {targetPlatform: target, version} = item;
    const key = target + '/' + version;
    if (Object.hasOwn(state, key) && !retest.includes(key)) continue;
    const dir = temporaryDirectory('caa-compat-');
    try {
      const codex = await extractPackage(dir, version, target);
      const result = await verify(host, dir, codex, target, version);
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
    } finally { fs.rmSync(dir, {recursive: true, force: true, maxRetries: 5}); }
  }
}

async function main() {
  if (process.platform !== 'darwin' && localTarget !== windowsTarget) {
    throw Error('This compatibility runner requires macOS or Windows x64.');
  }
  fs.mkdirSync(stateDir, {recursive: true});
  const lock = path.join(stateDir, 'run.lock');
  if (windows) fs.closeSync(fs.openSync(lock, 'wx'));
  else checkCommand('/usr/bin/shlock', ['-p', String(process.pid), '-f', lock]);
  try {
    if (process.argv.length === 2) {
      await poll();
      return;
    }
    assert.equal(process.argv.length, 3, 'Usage: npm run test:compatibility -- [path-to-pristine-Codex-extension]');
    build();
    const host = prepareHost();
    try {
      const dir = temporaryDirectory('caa-compat-');
      try {
        const result = await verify(host, dir, path.resolve(process.argv[2]), localTarget);
        emit(result);
        if (result.status !== 'pass') process.exitCode = result.status === 'fail' ? 1 : 2;
      } finally { fs.rmSync(dir, {recursive: true, force: true, maxRetries: 5}); }
    } finally { host.dispose(); }
  } finally { fs.unlinkSync(lock); }
}

main().catch(error => {
  emit({status: 'monitor-error', error: error.message});
  process.exitCode = 2;
});
