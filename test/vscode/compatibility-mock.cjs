const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

const file = name => path.join(__dirname, name + '.jsonl');
const log = (name, message) => fs.appendFileSync(file(name), JSON.stringify(message) + '\n');
const send = message => process.stdout.write(JSON.stringify(message) + '\n');
let initialized = false;
let delivered = 0;

setInterval(() => {
  if (!initialized || !fs.existsSync(file('requests'))) return;
  const lines = fs.readFileSync(file('requests'), 'utf8').split('\n');
  for (const line of lines.slice(delivered, -1)) {
    const request = JSON.parse(line);
    delivered++;
    log('delivered', {id: request.id});
    send(request);
  }
}, 40).unref();

readline.createInterface({input: process.stdin}).on('line', line => {
  const message = JSON.parse(line);
  log('received', message.method ? {method: message.method} : message);
  if (message.method === 'initialize') {
    initialized = true;
    send({id: message.id, result: {
      userAgent: 'codex/0.0.0', codexHome: process.env.CODEX_HOME,
      platformFamily: process.platform === 'win32' ? 'windows' : 'unix',
      platformOs: {darwin: 'macos', win32: 'windows'}[process.platform] ?? process.platform
    }});
  } else if (message.method && message.id != null) {
    const result = message.method === 'account/read' ? {account: null, requiresOpenaiAuth: true} : {};
    send({id: message.id, result});
  }
});
