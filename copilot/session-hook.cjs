// Standalone Copilot command hook. No shell execution and no event payloads in logs.
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const hash = s => crypto.createHash('sha256').update(s).digest('hex');
function sign(token, text) {
  return crypto.createHmac('sha256',token).update(text).digest('hex');
}
function folder(cwd) {
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) return '';
  const real = fs.realpathSync.native(cwd);
  return hash(process.platform === 'win32' ? real.toLowerCase() : real);
}

// These checks reduce common mistakes. They cannot establish what a script does.
const sensitive = /\b(?:remove-item|rm|rmdir|del|erase|rd|shutdown|reboot|format-volume|clear-disk|stop-process|sudo|runas|invoke-expression|iex|invoke-webrequest|invoke-restmethod|curl|wget|mkfs|chmod|chown|set-executionpolicy)\b|\bgit\s+(?:push|clean|reset|restore|checkout)\b|\b(?:drop|truncate)\s+(?:database|table)\b|\bdelete\s+from\b|\b(?:requestSandboxBypass|unsandboxed)\b|(?:^|\s)-(?:enc|encodedcommand)\b|\.(?:copilot|ssh|aws|vscode|git)[\\/]/i;
function message(event, phase) {
  if (!event || typeof event.sessionId !== 'string' || !event.sessionId.trim() ||
      !Number.isSafeInteger(event.timestamp) || Math.abs(Date.now()-event.timestamp)>60000) return;
  const root = folder(event.cwd);
  if (!root) return;
  const common = {root, session:hash(event.sessionId)};
  if (phase==='bind') {
    const match = typeof event.prompt==='string' && /^CAA-([a-f0-9]{16})(?:\s|$)/.exec(event.prompt.trim());
    return match ? {...common,kind:'bind',code:match[1]} : undefined;
  }
  if (phase!=='tool' || !['powershell','bash'].includes(event.toolName)) return;
  let args = event.toolArgs;
  if (typeof args==='string') args=JSON.parse(args);
  if (!args || typeof args.command!=='string' || !args.command.trim()) return;
  const review = event.requestSandboxBypass || event.requestSandboxPermissive ||
    Object.keys(args).some(k=>/bypass|permissive|unsandbox|escalat|elevat|outsideSandbox/i.test(k) && args[k]!==false) ||
    sensitive.test(args.command);
  return {...common,kind:review?'review':'tool',id:hash(JSON.stringify([event.timestamp,event.toolName,args.command]))};
}

function run() {
  const [, , phase, endpoint, token] = process.argv;
  let data='', size=0, socket, done=false;
  function finish(allow=false) {
    if (done) return;
    done=true;
    clearTimeout(timer);
    socket?.destroy();
    process.stdout.write(allow ? '{"permissionDecision":"allow"}' : '{}');
  }
  const timer=setTimeout(()=>finish(),1800);
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk=>{ size+=chunk.length; if(size<=524288) data+=chunk; });
  process.stdin.on('error',()=>finish());
  process.stdin.on('end',()=>{
    try {
      if(done || size>524288) return finish();
      const msg=message(JSON.parse(data),phase);
      if(!msg) return finish();
      const body=JSON.stringify(msg);
      socket=net.createConnection(endpoint,()=>socket.write(JSON.stringify({body,signature:sign(token,body)})+'\n'));
      let reply='';
      socket.setEncoding('utf8');
      socket.on('data',chunk=>{reply+=chunk; if(reply.length>100) finish();});
      socket.on('end',()=>finish(msg.kind==='tool' && 'id' in msg && reply===sign(token,'allow:'+msg.id)));
      socket.on('error',()=>finish());
    } catch { finish(); }
  });
}
if (require.main===module) run();
module.exports={message,folder,hash,sign};
