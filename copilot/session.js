const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const net = require('node:net');
const {hash,folder,sign} = require('./session-hook.cjs');
const {blockers,terminal} = require('./rules');
const random = n=>crypto.randomBytes(n).toString('hex');
const hookName = 'local-tools-copilot-autoaccept-vscode.json';

function restrictions(env) {
  const result=blockers(env,terminal);
  if (env.get('chat.useHooks')!==true || env.get('chat.hooks.allowManagedOnly')===true ||
      env.get('chat.customizations.strictPluginOnly')===true) result.push('掛鉤未啟用或來源受限');
  if (Object.values(env.read(terminal)||{}).some(x=>x===false || x?.approve===false)) {
    result.push('已有要求確認的使用者規則，保留原核准流程');
  }
  return result;
}

function sessionGate({root,code,preview,allowed,notify}) {
  let session;
  const seen = new Set();
  return msg=>{
    if (!allowed() || msg.root!==root || !/^[a-f0-9]{64}$/.test(msg.session)) return false;
    if (msg.kind==='bind' && !session && msg.code===code) {
      session=msg.session;
      notify('bound');
      return false;
    }
    if (!session || session!==msg.session || !['tool','review'].includes(msg.kind) ||
        !/^[a-f0-9]{64}$/.test(msg.id) || seen.has(msg.id) || seen.size>=4096) return false;
    seen.add(msg.id);
    const result=msg.kind==='review'?'review':preview?'preview':'allow';
    notify(result);
    return result==='allow';
  };
}

function hooksFolder() {
  const home=process.env.COPILOT_HOME || path.join(os.homedir(),'.copilot');
  if (!path.isAbsolute(home)) throw Error('COPILOT_HOME 必須是絕對路徑。');
  return path.join(home,'hooks');
}
function nodePath() {
  const candidates=process.platform==='win32'
    ? [path.join(process.env.ProgramFiles || 'C:\\Program Files','nodejs','node.exe')]
    : ['/opt/homebrew/bin/node','/usr/local/bin/node','/usr/bin/node'];
  return candidates.find(p=>fs.existsSync(p));
}

// A single user hook per machine. The socket and session binding exist only
// while this VS Code window is armed. Keep a standalone runner for stale hooks.
async function start({directory,storage,workspace,node,preview,allowed,notify}) {
  const root=folder(workspace);
  if(!root || !allowed()) throw Error('目前環境不允許工作階段核准。');
  const file=path.join(directory,hookName);
  const code=random(8), token=random(32);
  const pipe=process.platform==='win32' ? '\\\\.\\pipe\\caa-'+random(16) :
    path.join('/tmp','caa-'+random(16)+'.sock');
  const gate=sessionGate({root,code,preview,allowed,notify});
  let active=false, content;
  const sockets=new Set();
  const server=net.createServer(socket=>{
    sockets.add(socket);
    socket.on('close',()=>sockets.delete(socket));
    socket.on('error',()=>socket.destroy());
    socket.setTimeout(2000,()=>socket.destroy());
    let data='';
    socket.setEncoding('utf8');
    socket.on('data',chunk=>{
      data+=chunk;
      if(data.length>1024) return socket.destroy();
      if(!data.includes('\n')) return;
      socket.pause();
      try {
        const {body,signature}=JSON.parse(data);
        if(signature!==sign(token,body)) return socket.destroy();
        const msg=JSON.parse(body);
        const ok=active && gate(msg);
        socket.end(ok?sign(token,'allow:'+msg.id):'');
      } catch { socket.destroy(); }
    });
  });
  const stop=()=>{
    active=false;
    for(const socket of sockets) socket.destroy();
    server.close();
    if(content && fs.existsSync(file) && fs.readFileSync(file,'utf8')===content) fs.unlinkSync(file);
  };
  await new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(pipe,()=>resolve(undefined));
  });
  try {
    fs.mkdirSync(storage,{recursive:true,mode:0o700});
    fs.mkdirSync(directory,{recursive:true,mode:0o700});
    const source=fs.readFileSync(path.join(__dirname,'session-hook.cjs'));
    const runner=path.join(storage,'hook-'+hash(source).slice(0,16)+'.cjs');
    if (!fs.existsSync(runner)) fs.writeFileSync(runner,source,{flag:'wx',mode:0o600});
    if (!fs.readFileSync(runner).equals(source)) throw Error('掛鉤程式與套件版本不符。');
    const command=phase=>({type:'command',exec:node,args:[runner,phase,pipe,token],timeoutSec:5});
    const json=JSON.stringify({version:1,hooks:{userPromptSubmitted:[command('bind')],
      preToolUse:[{...command('tool'),matcher:'bash|powershell'}]}},null,2);
    if (!allowed()) throw Error('環境已變更，未啟用。');
    fs.writeFileSync(file,json,{flag:'wx',mode:0o600});
    content=json;
    active=true;
    return {stop,code};
  } catch(e) {
    stop();
    if(e.code==='EEXIST') throw Error('已有視窗啟用，或上次異常結束留下掛鉤。請查看測試指南。');
    throw e;
  }
}
module.exports={start,restrictions,nodePath,hooksFolder,sessionGate,hookName};
