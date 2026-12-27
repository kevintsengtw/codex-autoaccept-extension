const {spawn} = require('node:child_process');
const {createInterface} = require('node:readline');
const {randomBytes} = require('node:crypto');
const path = require('node:path');

const scanResults = new Set(['candidate', 'background', 'marker', 'idle', 'manual', 'duplicate', 'changed']);
const confirmResults = new Set(['invoked', 'manual', 'changed']);

function watch({allowed, focused, update, launch = spawn, interval = 750}) {
  const marker = 'CAA-' + randomBytes(12).toString('hex');
  const exe = path.join(__dirname, 'bin', 'CopilotTerminalApproval.exe');
  const child = launch(exe, [marker], {windowsHide: true, stdio: ['pipe', 'pipe', 'pipe']});
  const lines = createInterface({input: child.stdout});
  let phase = 'starting';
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

  function setDeadline() {
    clearTimeout(deadline);
    deadline = setTimeout(() => stop('error', 'Windows 輔助程式沒有回應。'), 10000);
  }

  function report(state) {
    update(state, count, marker);
  }

  function send(request) {
    if (phase === 'stopped') return;
    if (!allowed()) return stop('off');
    if (!focused()) {
      if (request === 'confirm') return stop('off');
      report('background');
      timer = setTimeout(() => send('scan'), interval);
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
    stop('error', 'Windows 輔助程式已結束' + (Number.isInteger(code) ? '（代碼 ' + code + '）' : '') +
      (/^0x[A-F0-9]{8}$/.test(hresult) ? ' ' + hresult : ''));
  });
  for (const stream of [child, child.stdin, child.stdout, child.stderr]) {
    stream.on('error', error => {
      const code = 'code' in error ? error.code : '';
      stop('error', '無法執行 Windows 輔助程式' + (['EACCES', 'EPERM', 'ENOENT', 'EPIPE'].includes(String(code)) ? '（' + code + '）' : '') + '。');
    });
  }

  lines.on('line', result => {
    if (phase === 'stopped') return;
    clearTimeout(deadline);
    const valid = (phase === 'starting' && result === 'ready') ||
      (phase === 'scan' && scanResults.has(result)) || (phase === 'confirm' && confirmResults.has(result));
    if (!valid) return stop('error', 'Windows 輔助程式回覆格式錯誤。');
    if (result === 'candidate') return send('confirm');
    if (result === 'invoked') count++;
    phase = 'waiting';
    report(result);
    timer = setTimeout(() => send('scan'), interval);
  });

  report('starting');
  setDeadline();
  return stop;
}

module.exports = {watch};
