const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {PassThrough} = require('node:stream');
const test = require('node:test');
const {watch} = require('../windows');
const {removeLegacyRules} = require('../legacy');

function scenario(t, focusAfterScan = true) {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(),
    kill() { this.killed = true; }
  });
  let scans = 0;
  const sent = [], updates = [];
  const stop = watch({
    allowed: () => true,
    focused: () => focusAfterScan || scans === 0,
    interval: 1,
    launch: (exe, args, options) => {
      assert.equal(path.basename(exe), 'CopilotTerminalApproval.exe');
      assert.match(args[0], /^CAA-[a-f0-9]{24}$/);
      assert.equal(options.windowsHide, true);
      return child;
    },
    update: (state, count, marker) => updates.push({state, count, marker})
  });
  t.after(stop);
  const done = new Promise(resolve => {
    child.stdin.on('data', chunk => {
      const request = chunk.toString().trim();
      sent.push(request);
      if (request === 'confirm') child.stdout.write('invoked\n');
      if (request === 'scan') {
        scans++;
        if (scans <= 3) child.stdout.write('candidate\n');
        else { stop(); resolve(); }
        if (!focusAfterScan) resolve();
      }
    });
  });
  child.stdout.write('ready\n');
  return {child, sent, updates, done};
}

test('連續三張確認卡片各送一次核准，OFF 結束輔助程式', async t => {
  const {child, sent, updates, done} = scenario(t);
  await done;
  assert.deepEqual(sent, ['scan','confirm','scan','confirm','scan','confirm','scan']);
  assert.equal(updates.at(-1).count, 3);
  assert.equal(updates.at(-1).state, 'off');
  assert.equal(child.killed, true);
});

test('掃描後切換視窗，保留人工核准', async t => {
  const {child, sent, done} = scenario(t, false);
  await done;
  assert.deepEqual(sent, ['scan']);
  assert.equal(child.killed, true);
});

test('移除舊版規則並保留修改過的規則', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'copilot-legacy-'));
  t.after(() => fs.rm(directory, {recursive:true,force:true}));
  const group = 'chat.tools.terminal.autoApprove';
  const record = path.join(directory, 'managed-rules.json');
  await fs.writeFile(record, JSON.stringify([{group, keys:['old','changed','readme']}]));
  let settings = {old:true, changed:false, readme:{approve:true,matchCommandLine:true}, own:true};
  const config = {inspect: () => ({globalValue:settings}), update: async (_, value) => {settings = value;}};
  await removeLegacyRules(directory, config, 1);
  assert.deepEqual(settings, {changed:false,own:true});
  await assert.rejects(fs.access(record), {code:'ENOENT'});
});
