const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const file = name => path.join(__dirname, name);
const read = name => fs.readFileSync(file(name));
const messages = name => fs.existsSync(file(name))
  ? read(name).toString().split('\n').slice(0, -1).map(JSON.parse)
  : [];
const send = request => fs.appendFileSync(file('requests.jsonl'), JSON.stringify(request) + '\n');

function fileIdentity(filename) {
  const resolved = fs.realpathSync.native(filename);
  return process.platform === 'win32' ? resolved.replace(/^([A-Z]):/, (_, drive) => drive.toLowerCase() + ':') : resolved;
}

async function until(check, message) {
  const end = Date.now() + 20000;
  while (Date.now() < end) {
    if (check()) return;
    await delay(100);
  }
  assert.fail(message);
}

function params(id) {
  return {itemId: id, threadId: 'test-thread', turnId: 'test-turn', startedAtMs: 0};
}

function command(id, kind = 'command') {
  return {id, method: 'item/commandExecution/requestApproval', params: {
    ...params(id), kind, command: 'git status', availableDecisions: ['accept', 'decline']
  }};
}

exports.run = async () => {
  try {
    const {mode, codexVersion, autoAcceptVersion} = JSON.parse(read('case.json'));
    const autoAccept = vscode.extensions.getExtension('local-tools.codex-autoaccept');
    const codex = vscode.extensions.getExtension('openai.chatgpt');
    assert.equal(codex?.packageJSON.version, codexVersion, 'Loaded Codex version');
    assert.equal(autoAccept?.packageJSON.version, autoAcceptVersion, 'Loaded Auto-Accept version');
    await until(() => autoAccept.isActive && codex.isActive, 'Extensions did not activate');
    await until(() => messages('received.jsonl').some(x => x.method === 'initialize'), 'Mock app server did not initialize');

    const entry = path.join(codex.extensionPath, 'out/extension.js');
    const runtime = mode === 'disk'
      ? path.join(codex.extensionPath, 'out/codex-autoaccept-runtime.cjs')
      : path.join(autoAccept.extensionPath, 'dist/gui-runtime.js');
    // Requiring from the test runner can create a second cache entry with a different drive-letter case.
    const runtimeIdentity = fileIdentity(runtime);
    const entryIdentity = fileIdentity(entry);
    const loaded = Object.values(require.cache).filter(module =>
      module.filename && path.basename(module.filename) === path.basename(runtime) && fileIdentity(module.filename) === runtimeIdentity
    ).map(module => module.exports?.loadedFrom?.()).filter(Boolean);
    assert(loaded.some(filename => fileIdentity(filename) === entryIdentity), 'Expected integration did not load');
    assert.ok(fs.readFileSync(entry).equals(read('expected-source.js')), 'VS Code changed the expected disk bundle');

    send(command('test-human', 'humanCommand'));
    send(command('test-command'));
    send({id: 'test-file', method: 'item/fileChange/requestApproval', params: params('test-file')});
    const replies = () => messages('received.jsonl').filter(x => typeof x.id === 'string' && x.id.startsWith('test-'));
    await until(() => replies().length >= 2 && messages('delivered.jsonl').length === 3, 'Eligible requests were not auto-approved');
    assert.equal(await vscode.commands.executeCommand('codexAutoAccept.toggle'), false);
    send(command('test-off'));
    await until(() => messages('delivered.jsonl').length === 4, 'OFF request did not reach Codex');
    await delay(800);
    assert.deepEqual(replies().map(x => ({id: x.id, decision: x.result?.decision})).sort((a, b) => a.id.localeCompare(b.id)),
      [{id: 'test-command', decision: 'accept'}, {id: 'test-file', decision: 'accept'}]);
    fs.writeFileSync(file('result.json'), JSON.stringify({ok: true, vscode: vscode.version}));
  } catch (error) {
    fs.writeFileSync(file('result.json'), JSON.stringify({ok: false, error: error.message}));
    throw error;
  }
};
