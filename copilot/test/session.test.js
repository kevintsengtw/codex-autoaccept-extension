const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const exec=require('node:util').promisify(require('node:child_process').execFile);
const {start,restrictions,hookName}=require('../session');
const {message}=require('../session-hook.cjs');
const {terminal}=require('../rules');

async function setup(t,preview=false) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'caa test-'));
  const settings={workspace:root,storage:path.join(root,'storage'),directory:path.join(root,'hooks'),
    node:process.execPath,allowed:()=>true,preview,notify:event=>log.push(event)};
  const log=[];
  const live=await start(settings);
  t.after(()=>{live.stop();fs.rmSync(root,{recursive:true,force:true});});
  const file=path.join(settings.directory,hookName);
  const {hooks}=JSON.parse(fs.readFileSync(file,'utf8'));
  const base={cwd:root,sessionId:'example-1'};
  const run=async(name,event)=>{
    const [{exec:bin,args}]=hooks[name];
    const proc=exec(bin,args,{timeout:4000});
    proc.child.stdin.end(JSON.stringify({...base,timestamp:Date.now(),...event}));
    const {stdout,stderr}=await proc;
    assert.equal(stderr,'');
    return JSON.parse(stdout);
  };
  const bind=(data={})=>run('userPromptSubmitted',{prompt:'CAA-'+live.code+' test',...data});
  const tool=(data={})=>run('preToolUse',{toolName:'powershell',toolArgs:{command:'git status'},...data});
  return {bind,tool,log,live,settings,file};
}

test('真正的掛鉤子程序可綁定、連續處理、隔離其他聊天、去重及停止',async t=>{
  const {bind,tool,live,log,file,settings}=await setup(t);
  const allow={permissionDecision:'allow'};
  assert.deepEqual(await bind({prompt:'unrelated'}),{});
  assert.deepEqual(await tool(),{});
  assert.deepEqual(await bind(),{});
  const timestamp=Date.now();
  assert.deepEqual(await tool({timestamp}),allow);
  assert.deepEqual(await tool({timestamp}),{});
  assert.deepEqual(await bind({sessionId:'example-2'}),{});
  assert.deepEqual(await tool({sessionId:'example-2'}),{});
  assert.deepEqual(await tool({cwd:settings.storage}),{});
  assert.deepEqual(await tool({toolArgs:JSON.stringify({command:'$s="tool.exe"; & $s list'})}),allow);
  assert.deepEqual(await tool({toolArgs:{command:"$OutputEncoding=[Text.UTF8Encoding]::new($false)\n@'\n## test\n'@ | Write-Output"}}),allow);
  assert.deepEqual(await tool({toolName:'bash',toolArgs:{command:'rm -rf foo'}}),{});
  assert.deepEqual(await tool({toolArgs:{command:'test',requestSandboxBypass:true}}),{});
  assert.deepEqual(await tool({toolName:'mcp'}),{});
  assert.deepEqual(log,['bound','allow','allow','allow','review','review']);
  live.stop();
  assert.equal(fs.existsSync(file),false);
  assert.deepEqual(await tool(),{});
});
test('預覽不授權，其他視窗不能覆蓋，外部變更保留',async t=>{
  const {bind,tool,live,log,settings,file}=await setup(t,true);
  await assert.rejects(start(settings),/已有視窗/);
  await bind();
  assert.deepEqual(await tool(),{});
  assert.deepEqual(log,['bound','preview']);
  fs.writeFileSync(file,'{}');
  live.stop();
  assert.equal(fs.readFileSync(file,'utf8'),'{}');
});
test('缺少事件身分、時戳過期或命令未知時保留原流程',()=>{
  const base={sessionId:'a',timestamp:Date.now(),cwd:__dirname,toolName:'bash',toolArgs:{command:'date'}};
  for(const invalid of [{sessionId:''},{timestamp:1},{cwd:''},{toolArgs:{}},{toolName:'edit'}]){
    assert.equal(message({...base,...invalid},'tool'),undefined);
  }
});
test('工作階段尊重停用掛鉤、工具限制與使用者要求確認的選項',()=>{
  const config={'chat.agent.enabled':true,'chat.tools.global.autoApprove':false,
    'chat.tools.terminal.enableAutoApprove':true,'chat.useHooks':true,[terminal]:{}};
  const env={trusted:true,local:true,get:k=>config[k],read:()=>undefined};
  assert.deepEqual(restrictions(env),[]);
  for(const [key,value] of Object.entries({'chat.useHooks':false,'chat.hooks.allowManagedOnly':true,
    'chat.tools.terminal.enableAutoApprove':false,'chat.tools.eligibleForAutoApproval':{shell:false}})){
    assert.ok(restrictions({...env,get:k=>k===key?value:config[k]}).length);
  }
  assert.ok(restrictions({...env,read:()=>({cmd:false})}).length);
});
