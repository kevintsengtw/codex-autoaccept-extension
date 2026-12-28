const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const path = require('node:path');
const {PassThrough} = require('node:stream');
const test = require('node:test');
const {watch} = require('../windows');

function scenario(t, {
  startFocused = true, focusAfterScan = true, invokeFails = false, recheckResult,
  scanResponses = ['candidate', 'candidate', 'candidate']
} = {}) {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(),
    kill() { this.killed = true; }
  });
  let scans = 0, hasFocus = startFocused;
  const sent = [], updates = [];
  let waitingForFocus;
  const waiting = new Promise(resolve => { waitingForFocus = resolve; });
  const stop = watch({
    allowed: () => true,
    focused: () => hasFocus,
    interval: 1,
    launch: (exe, args, options) => {
      assert.equal(path.basename(exe), 'CopilotTerminalApproval.exe');
      assert.match(args[0], /^CAA-[a-f0-9]{24}$/);
      assert.equal(options.windowsHide, true);
      return child;
    },
    update: (state, count, marker, detail) => {
      updates.push({state, count, marker, detail});
      if (state === 'background') waitingForFocus();
    }
  });
  t.after(stop);
  const done = new Promise(resolve => {
    child.stdin.on('data', chunk => {
      const request = chunk.toString().trim();
      sent.push(request);
      if (request === 'bind') child.stdout.write('bound\n');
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
      if (request === 'scan') {
        if (!focusAfterScan) hasFocus = false;
        const response = scanResponses[scans++];
        if (response) child.stdout.write(response + '\n');
        else { stop(); resolve(); }
      }
    });
  });
  child.stdout.write('ready\n');
  return {child, sent, updates, done, waiting, focus: () => { hasFocus = true; }};
}

test('連續三張確認卡片各送一次核准，OFF 結束輔助程式', async t => {
  const {child, sent, updates, done} = scenario(t);
  await done;
  assert.deepEqual(sent, ['bind', 'scan', 'confirm', 'scan', 'confirm', 'scan', 'confirm', 'scan']);
  assert.equal(updates.at(-1).count, 3);
  assert.equal(updates.at(-1).state, 'off');
  assert.equal(child.killed, true);
});

test('逐張檢查輪播，已送出的卡片與其他工具維持原本狀態', async t => {
  const {sent, updates, done} = scenario(t, {
    scanResponses: ['candidate', 'duplicate', 'candidate', 'card-title', 'candidate', 'card-none']
  });
  await done;
  assert.deepEqual(sent, [
    'bind', 'scan', 'confirm', 'scan', 'scan', 'confirm', 'scan', 'scan', 'confirm', 'scan', 'scan'
  ]);
  assert.deepEqual(updates.filter(update => update.state === 'invoked').map(update => update.count), [1, 2, 3]);
  assert.ok(updates.some(update => update.state === 'card-title' && update.count === 2));
});

test('綁定後失去焦點，原視窗仍會繼續逐張核准', async t => {
  const {child, sent, updates, done} = scenario(t, {focusAfterScan: false});
  await done;
  assert.deepEqual(sent, ['bind', 'scan', 'confirm', 'scan', 'confirm', 'scan', 'confirm', 'scan']);
  assert.deepEqual(updates.filter(update => update.state === 'invoked').map(update => update.count), [1, 2, 3]);
  assert.equal(child.killed, true);
});

test('首次綁定前等待此 VS Code 視窗取得焦點', async t => {
  const {sent, done, waiting, focus} = scenario(t, {startFocused: false, scanResponses: ['candidate']});
  await waiting;
  assert.deepEqual(sent, []);
  focus();
  await done;
  assert.deepEqual(sent, ['bind', 'scan', 'confirm', 'scan']);
});

test('背景視窗暫時不可用時保持同一個綁定並等待', async t => {
  const {sent, updates, done} = scenario(t, {
    focusAfterScan: false, scanResponses: ['window-unavailable', 'window-refresh', 'window-marker', 'candidate']
  });
  await done;
  assert.deepEqual(sent, ['bind', 'scan', 'scan', 'scan', 'scan', 'confirm', 'scan']);
  assert.equal(updates.at(-1).count, 1);
  for (const state of ['window-unavailable', 'window-refresh', 'window-marker']) {
    const update = updates.find(update => update.state === state);
    assert.match(update.marker, /^CAA-/);
    assert.equal(update.count, 0);
  }
});

test('重驗時批次控制項出現在卡片範圍內，回報原因且保持 ON', async t => {
  const {child, sent, updates, done} = scenario(t, {recheckResult: 'card-batch'});
  await done;
  assert.deepEqual(sent, ['bind', 'scan', 'confirm']);
  assert.equal(updates.at(-1).state, 'card-batch');
  assert.equal(updates.at(-1).count, 0);
  assert.match(updates.at(-1).marker, /^CAA-/);
  assert.equal(child.killed, undefined);
});

test('Invoke 結果不明時保留操作階段和 HRESULT，停止且不重送', async t => {
  const {child, sent, updates, done} = scenario(t, {invokeFails: true});
  await done;
  assert.deepEqual(sent, ['bind', 'scan', 'confirm']);
  assert.equal(child.killed, true);
  assert.equal(updates.at(-1).count, 0);
  assert.equal(updates.at(-1).state, 'error');
  assert.match(updates.at(-1).detail, /^A03 .*0x80040201$/);
});
