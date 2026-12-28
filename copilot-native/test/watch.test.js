const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const path = require('node:path');
const {PassThrough} = require('node:stream');
const test = require('node:test');
const {watch} = require('../windows');

function scenario(t, {focusAfterScan = true, invokeFails = false, recheckResult} = {}) {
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
    update: (state, count, marker, detail) => updates.push({state, count, marker, detail})
  });
  t.after(stop);
  const done = new Promise(resolve => {
    child.stdin.on('data', chunk => {
      const request = chunk.toString().trim();
      sent.push(request);
      if (request === 'confirm') {
        if (recheckResult) {
          child.stdout.write(recheckResult + '\n');
          resolve();
          return;
        }
        child.stdout.write('attempting\n');
        if (invokeFails) {
          child.stderr.write('0x80040201\n');
          child.emit('close', 1);
          resolve();
        } else {
          child.stdout.write('invoked\n');
        }
      }
      if (request === 'cancel') {
        child.stdout.write('background\n');
        resolve();
      }
      if (request === 'scan') {
        scans++;
        if (scans <= 3) child.stdout.write('candidate\n');
        else { stop(); resolve(); }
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
  const {child, sent, updates, done} = scenario(t, {focusAfterScan: false});
  await done;
  assert.deepEqual(sent, ['scan', 'cancel']);
  assert.equal(updates.at(-1).state, 'background');
  assert.match(updates.at(-1).marker, /^CAA-/);
  assert.equal(child.killed, undefined);
});

test('重驗時卡片已進入多筆輪播，回報批次原因且保持 ON', async t => {
  const {child, sent, updates, done} = scenario(t, {recheckResult: 'card-batch'});
  await done;
  assert.deepEqual(sent, ['scan', 'confirm']);
  assert.equal(updates.at(-1).state, 'card-batch');
  assert.equal(updates.at(-1).count, 0);
  assert.match(updates.at(-1).marker, /^CAA-/);
  assert.equal(child.killed, undefined);
});

test('Invoke 結果不明時保留操作階段和 HRESULT，停止且不重送', async t => {
  const {child, sent, updates, done} = scenario(t, {invokeFails: true});
  await done;
  assert.deepEqual(sent, ['scan', 'confirm']);
  assert.equal(child.killed, true);
  assert.equal(updates.at(-1).count, 0);
  assert.equal(updates.at(-1).state, 'error');
  assert.match(updates.at(-1).detail, /^A03 .*0x80040201$/);
});
