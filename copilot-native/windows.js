const {spawn} = require('node:child_process');
const {createInterface} = require('node:readline');
const {randomBytes} = require('node:crypto');
const path = require('node:path');

const bindResults = new Set([
  'bound', 'background', 'window-owner', 'window-tree', 'window-marker', 'window-unavailable', 'changed'
]);
const readResults = new Set([
  'window-tree', 'window-marker', 'window-unavailable', 'window-refresh',
  'card-none', 'card-multiple', 'card-title', 'card-restricted', 'card-size', 'card-scope', 'card-batch',
  'button-missing', 'button-disabled', 'changed'
]);
const confirmResults = new Set(['attempting', 'button-pattern']);
const stages = {
  starting: 'S01 啟動', bind: 'W01 視窗綁定', scan: '視窗／卡片掃描', confirm: 'A02 按鈕重驗', invoke: 'A03 按鈕操作'
};

function watch({allowed, focused, update, launch = spawn, interval = 750}) {
  const marker = 'CAA-' + randomBytes(12).toString('hex');
  const exe = path.join(__dirname, 'bin', 'CopilotTerminalApproval.exe');
  const child = launch(exe, [marker], {windowsHide: true, stdio: ['pipe', 'pipe', 'pipe']});
  const lines = createInterface({input: child.stdout});
  let phase = 'starting';
  let bound = false;
  let timer, deadline, count = 0, errorCode = '';

  function stop(reason = 'off', detail = '') {
    if (phase === 'stopped') return;
    phase = 'stopped';
    clearTimeout(timer);
    clearTimeout(deadline);
    lines.close();
    child.kill();
    update(reason, count, undefined, detail);
  }

  function fail(detail) {
    stop('error', (stages[phase] || 'S02 等待掃描') + '｜' + detail);
  }

  function setDeadline() {
    clearTimeout(deadline);
    deadline = setTimeout(() => fail('Windows 輔助程式沒有回應。'), 10000);
  }

  function report(state) {
    update(state, count, marker);
  }

  function scheduleScan() {
    timer = setTimeout(() => send(bound ? 'scan' : 'bind'), interval);
  }

  function send(request) {
    if (phase === 'stopped') return;
    if (!allowed()) return stop('off');
    if (request === 'bind' && !focused()) {
      phase = 'waiting';
      report('background');
      scheduleScan();
      return;
    }
    phase = request;
    setDeadline();
    child.stdin.write(request + '\n');
  }

  child.stderr.setEncoding('utf8');
  child.stderr.on('data', chunk => {
    // The helper only emits an HRESULT. Never include arbitrary subprocess output.
    errorCode = (errorCode + chunk).slice(-64);
  });
  child.on('close', code => {
    const hresult = errorCode.trim();
    fail('Windows 輔助程式已結束' + (Number.isInteger(code) ? '（代碼 ' + code + '）' : '') +
      (/^0x[A-F0-9]{8}$/.test(hresult) ? ' ' + hresult : ''));
  });
  for (const stream of [child, child.stdin, child.stdout, child.stderr]) {
    stream.on('error', error => {
      const code = 'code' in error ? error.code : '';
      fail('無法與 Windows 輔助程式通訊' + (['EACCES', 'EPERM', 'ENOENT', 'EPIPE'].includes(String(code)) ? '（' + code + '）' : '') + '。');
    });
  }

  lines.on('line', result => {
    if (phase === 'stopped') return;
    clearTimeout(deadline);
    const valid = (phase === 'starting' && result === 'ready') ||
      (phase === 'bind' && bindResults.has(result)) ||
      (phase === 'scan' && (readResults.has(result) || result === 'candidate' || result === 'duplicate')) ||
      (phase === 'confirm' && (readResults.has(result) || confirmResults.has(result))) ||
      (phase === 'invoke' && (result === 'invoked' || result === 'changed'));
    if (!valid) return fail('Windows 輔助程式回覆格式錯誤。');
    if (result === 'candidate') {
      report(result);
      return send('confirm');
    }
    if (result === 'attempting') {
      phase = 'invoke';
      report(result);
      setDeadline();
      return;
    }
    if (result === 'bound') bound = true;
    if (result === 'invoked') count++;
    phase = 'waiting';
    report(result);
    scheduleScan();
  });

  report('starting');
  setDeadline();
  return stop;
}

module.exports = {watch};
