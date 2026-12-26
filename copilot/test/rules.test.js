const test = require('node:test');
const assert = require('node:assert/strict');
const {terminal, edits, candidates, blockers, plan, change} = require('../rules');
const sample = candidates();
const picked = [sample[0], sample.at(-1)];
function fixture() {
  const defaults = {
    'chat.agent.enabled':true, 'chat.tools.global.autoApprove':false,
    'chat.tools.terminal.enableAutoApprove':true,
    [terminal]:{rm:false},[edits]:{'**/.env':false}
  };
  const values = {};
  return {trusted:true,local:true,values,defaults,
    read:k=>values[k],write:async(k,v)=>{values[k]=v;},
    get:k=>[terminal,edits].includes(k)?{...defaults[k],...values[k]}:defaults[k]};
}
test('只加入勾選的規則，移除後保留原設定與中途新增的規則',async()=>{
  const env=fixture();
  env.values[terminal]={'git push':false};
  const entries=plan(env,picked);
  await change(env,entries,true);
  assert.equal(env.get(terminal).rm,false);
  assert.equal(env.read(terminal)[sample[0].key],true);
  assert.equal(env.read(terminal)[sample[1].key],undefined);
  assert.equal(env.read(edits)[picked[1].key],true);
  env.values[terminal]['npm audit']=true;
  await change(env,entries,false);
  assert.deepEqual(env.read(terminal),{'git push':false,'npm audit':true});
  assert.equal(env.read(edits),undefined);
});
test('既有規則、設定無效或沒有選取時，停止新增',()=>{
  const env=fixture();
  for(const value of [true,false,null]) {
    env.values[terminal]={[sample[0].key]:value};
    assert.throws(()=>plan(env,picked));
  }
  env.values[terminal]=[];
  assert.throws(()=>plan(env,picked));
  assert.throws(()=>plan(env,[]));
});
test('禁用、全域核准、工具限制及非本機環境不新增',()=>{
  for(const [key,val] of Object.entries({'chat.agent.enabled':false,'chat.disableAIFeatures':true,
    'chat.tools.global.autoApprove':true,'chat.tools.eligibleForAutoApproval':{shell:false},
    'chat.tools.terminal.enableAutoApprove':false})) {
    const env=fixture();
    env.defaults[key]=val;
    assert.throws(()=>plan(env,picked));
  }
  for(const field of ['local','trusted']) assert.ok(blockers({...fixture(),[field]:false},edits).length);
});
test('政策變更後仍能清理，手動改成 false 的規則保留',async()=>{
  const env=fixture();
  const entries=plan(env,picked);
  await change(env,entries,true);
  env.trusted=false;
  env.values[terminal][sample[0].key]=false;
  await change(env,entries,false);
  assert.equal(env.read(terminal)[sample[0].key],false);
  assert.equal(env.read(edits),undefined);
});
test('命令規則有頭尾界線，排除萬用字元與複合指令',()=>{
  const rules=candidates(['dotnet test App.Tests.csproj'],['App.csproj']);
  const key=rules.find(r=>r.label.includes('App.Tests')).key;
  const re=new RegExp(key.slice(1,-1));
  assert.ok(re.test('dotnet test App.Tests.csproj'));
  assert.ok(!re.test('dotnet test App-Tests.csproj'));
  assert.ok(!re.test('dotnet test App.Tests.csproj -v'));
  for(const x of ['dotnet test; echo ok','npm run a && b','rm -rf','git push --force','.*']) assert.throws(()=>candidates([x]));
  for(const x of ['**/*','../a.cs','.env','settings.json','*csproj']) assert.throws(()=>candidates([],[x]));
});
test('沒有寫入或讀回不符會回報失敗',async()=>{
  const env=fixture();
  env.write=async()=>{};
  await assert.rejects(change(env,plan(env,picked),true),/讀回/);
});

test('繁中選單、預覽、取消、啟用、關閉與寫入失敗還原',async t=>{
  const fs=require('node:fs'), path=require('node:path');
  const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'copilot-test-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const env=fixture(), commands={}, status={show(){}}, errors=[];
  let confirm=false, failEdit=false;
  const noop=()=>{};
  const mock={
    workspace:{
      isTrusted:true,workspaceFolders:[{uri:{scheme:'file'}}],
      getConfiguration:()=>({get:env.get,inspect:k=>({globalValue:env.read(k)}),
        update:(k,v)=>{
          assert.ok([terminal,edits].includes(k));
          if(failEdit && k===edits) throw Error('寫入失敗');
          return env.write(k,v);
        }}),
      onDidChangeConfiguration:noop,onDidGrantWorkspaceTrust:noop,onDidChangeWorkspaceFolders:noop
    },
    env:{},ConfigurationTarget:{Global:1},StatusBarAlignment:{Right:1},
    commands:{registerCommand:(key,fn)=>{commands[key]=fn;}},
    window:{createOutputChannel:()=>({appendLine:noop}),createStatusBarItem:()=>status,
      onDidChangeWindowState:noop, showErrorMessage:msg=>errors.push(msg),
      showWarningMessage:()=>confirm?'加入規則':undefined,
      showInformationMessage:()=>confirm?'移除規則':undefined,
      showQuickPick:(items,opts)=>opts.canPickMany?[items[0],items.at(-1)]:items[1]}
  };
  const source=fs.readFileSync(require.resolve('../extension.js'),'utf8');
  const plugin={};
  require('node:vm').compileFunction(source,['exports','require'])(plugin,
    key=>key==='vscode'?mock:key==='./rules'?require('../rules'):require(key));
  plugin.activate({globalStorageUri:{fsPath:root},subscriptions:[]});
  const toggle=commands[status.command];
  await commands['copilotAutoAccept.preview']();
  await toggle();
  assert.match(status.text,/OFF/);
  assert.deepEqual(env.values,{});
  confirm=true;
  await toggle();
  assert.match(status.text,/ON/);
  assert.equal(env.read(terminal)[picked[0].key],true);
  await toggle();
  assert.match(status.text,/OFF/);
  assert.equal(env.read(terminal),undefined);
  failEdit=true;
  await toggle();
  assert.equal(errors.length,1);
  assert.match(errors[0],/寫入失敗/);
  assert.match(status.text,/OFF/);
  assert.equal(env.read(terminal),undefined);
  assert.deepEqual(fs.readdirSync(root),[]);
});
