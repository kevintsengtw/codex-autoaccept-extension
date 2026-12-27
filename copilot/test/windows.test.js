const test = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter,once} = require('node:events');
const {PassThrough} = require('node:stream');
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const {watch,restrictions} = require('../windows');
test('PowerShell 卡片辨識、重驗及三次模擬 Invoke',()=>{
  const ps=process.platform==='win32'?'powershell.exe':'pwsh';
  const out=execFileSync(ps,['-NoProfile','-NonInteractive','-File',path.join(__dirname,'card.ps1')]);
  assert.match(out.toString(),/PASS/);
});
function fixture(t,probe=false) {
  const fake=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),
    stderr:new PassThrough(),kill(){this.killed=true;}});
  const events=[];
  const state={focused:true,allowed:true};
  const stop=watch({probe,launch:()=>fake,delay:5,focused:()=>state.focused,allowed:()=>state.allowed,
    update:(...e)=>events.push(e)});
  t.after(stop);
  const send=line=>fake.stdout.write(line+'\n');
  const expect=async line=>{
    const [msg]=await once(fake.stdin,'data',{signal:AbortSignal.timeout(500)});
    assert.equal(msg.toString(),line+'\n');
  };
  return {fake,state,events,send,expect,stop};
}
test('連續確認三次，OFF 不再允許下一筆',async t=>{
  const {fake,events,send,expect,stop}=fixture(t);
  assert.match(events[0][2],/^CAA-[a-f0-9]{24}$/);
  send('ready');
  for(let count=1;count<=3;count++){
    await expect('scan');
    const next=expect('confirm');
    send('candidate');
    await next;
    send('invoked');
    assert.equal(events.at(-1)[1],count);
  }
  await expect('scan');
  stop();
  send('candidate');
  assert.equal(fake.killed,true);
  assert.deepEqual(events.at(-1),['off',3,null]);
});
for(const flag of ['focused','allowed']) test('確認前條件變更即停用 '+flag,async t=>{
  const {fake,state,events,send,expect}=fixture(t);
  send('ready');
  await expect('scan');
  state[flag]=false;
  send('candidate');
  assert.equal(fake.killed,true);
  assert.deepEqual(events.at(-1),['blocked',0,null]);
});
test('設定受限、使用者明確要求確認、工作區未信任皆不自動核准',()=>{
  const cfg={'chat.agent.enabled':true,'chat.tools.global.autoApprove':false,
    'chat.tools.terminal.enableAutoApprove':true,'chat.tools.terminal.autoApprove':{},
    'chat.tools.eligibleForAutoApproval':{},'chat.useHooks':false};
  const env={trusted:true,local:true,get:k=>cfg[k],inspect:()=>({})};
  assert.deepEqual(restrictions(env),[]);
  assert.ok(restrictions({...env,trusted:false}).length);
  assert.ok(restrictions({...env,inspect:()=>({globalValue:{cmd:false}})}).length);
  cfg['chat.tools.terminal.enableAutoApprove']=false;
  assert.ok(restrictions(env).length);
});
test('Windows 狀態列直接啟動及停止，首次警告取消不得啟用',async()=>{
  const fs=require('node:fs');
  const status={show(){}}, cmds={}, noop=()=>{};
  const cfg={'chat.agent.enabled':true,'chat.tools.global.autoApprove':false,
    'chat.tools.terminal.enableAutoApprove':true,'chat.tools.terminal.autoApprove':{},
    'chat.tools.eligibleForAutoApproval':{},'chat.useHooks':false};
  let accept=false,warnings=0,starts=0,stops=0;
  const window={createStatusBarItem:()=>status,createOutputChannel:()=>({appendLine:noop}),
    onDidChangeWindowState:noop,state:{focused:true},showWarningMessage:async(...args)=>{
      warnings++; return accept?args.at(-1):undefined;
    }};
  const mock={window,env:{},StatusBarAlignment:{Right:1},
    commands:{registerCommand:(name,cb)=>{cmds[name]=cb;}},
    workspace:{workspaceFolders:[{uri:{scheme:'file'}}],isTrusted:true,
      getConfiguration:()=>({get:k=>cfg[k],inspect:()=>({})}),
      onDidChangeConfiguration:noop,onDidChangeWorkspaceFolders:noop,onDidGrantWorkspaceTrust:noop}};
  const windows={...require('../windows'),watch:({update})=>{
    starts++; update('idle',0,'CAA-fake');
    return ()=>{stops++;update('off',0,null);};
  }};
  const plugin={};
  const source=fs.readFileSync(require.resolve('../extension.js'),'utf8');
  const localRequire=require('node:module').createRequire(require.resolve('../extension.js'));
  require('node:vm').compileFunction(source,['exports','require','process'])(plugin,
    key=>key==='vscode'?mock:key==='./windows'?windows:localRequire(key),{platform:'win32'});
  plugin.activate({extension:{packageJSON:require('../package.json')},globalStorageUri:{fsPath:__dirname},subscriptions:[]});
  assert.equal(status.command,'copilotAutoAccept.toggle');
  const click=cmds[status.command];
  await click();
  assert.equal(starts,0);
  accept=true;
  await click();
  assert.match(status.text,/ON/);
  assert.equal(status.accessibilityInformation.label,'CAA-fake');
  await click();
  assert.match(status.text,/OFF/);
  await click(); await click();
  assert.deepEqual([starts,stops,warnings],[2,2,2]);
});
test('只檢查啟動，通過後不發送 scan 或 confirm',async t=>{
  const {fake,events,send}=fixture(t,true);
  for(const code of ['uia','native','init','ready','candidate']) send(code);
  await new Promise(resolve=>setTimeout(resolve,20));
  assert.deepEqual(events.at(-1),['tested',0,null]);
  assert.equal(fake.stdin.readableLength,0);
  assert.equal(fake.killed,true);
});
test('啟動失敗顯示停止階段及代碼，排除路徑、指令與其他錯誤文字',t=>{
  for(const [steps,id,stage] of [[[],'PSSecurityException','P01'],[['uia'],'TypeNotFound','P02'],
    [['uia','native'],'CannotDefineNewType','P03'],[['uia','native','init'],'InvalidOperationException','P04']]){
    const {fake,events,send}=fixture(t,true);
    steps.forEach(send);
    fake.stderr.write(Buffer.from('secret-folder '+id+' private-command','utf16le'));
    fake.emit('close',1);
    const detail=events.at(-1)[3];
    assert.ok(detail.includes(stage)&&detail.includes(id)&&detail.includes('結束碼 ｜ 1'));
    assert.doesNotMatch(detail,/secret-folder|private-command/);
    assert.equal(fake.stdin.readableLength,0);
  }
});
test('啟動失敗且沒有結束碼時可識別找不到 PowerShell',t=>{
  const {fake,events}=fixture(t,true);
  fake.emit('error',Object.assign(Error('private'),{code:'ENOENT'}));
  assert.match(events.at(-1)[3],/ENOENT/);
  assert.doesNotMatch(events.at(-1)[3],/private/);
});
