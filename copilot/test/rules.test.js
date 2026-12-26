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
      showQuickPick:(items,opts)=>opts.canPickMany?[items[0],items.at(-1)]:items.find(i=>i.id==='rules')}
  };
  const source=fs.readFileSync(require.resolve('../extension.js'),'utf8');
  const plugin={};
  require('node:vm').compileFunction(source,['exports','require'])(plugin,
    key=>key==='vscode'?mock:key==='./rules'?require('../rules'):key==='./session'?require('../session'):key==='./windows'?require('../windows'):require(key));
  plugin.activate({extension:{packageJSON:require('../package.json')},globalStorageUri:{fsPath:root},subscriptions:[]});
  const toggle=commands['copilotAutoAccept.rules'];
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

test('Spectra 查詢規則分別比對 PowerShell 子命令，排除額外動作',async()=>{
  const env=fixture();
  const group=sample.find(i=>i.label.startsWith('Spectra'));
  const entries=plan(env,[group]);
  await change(env,entries,true);
  const patterns=Object.keys(env.read(terminal)).map(key=>new RegExp(key.slice(1,-2),'i'));
  const matches=text=>patterns.some(re=>re.test(text));
  for(const part of ['spectra --version','spectra list','spectra decisions "README" --json',
    'Select-Object -First 40','spectra decisions "sample README" --json','Select-Object -First 5',
    'Get-ChildItem docs\\spectra\\changes\\01-example -Recurse','% FullName',
    'Select-Object -ExpandProperty FullName']) assert.ok(matches(part),part);
  for(const part of ['spectra delete','spectra list; echo hi','spectra decisions "$(whoami)" --json',
    'spectra list > out','Get-ChildItem docs/spectra/changes/.. -Recurse','% OtherMethod',
    'spectra decisions "text" --json | another']) assert.ok(!matches(part),part);
  await change(env,entries,false);
  assert.equal(env.read(terminal),undefined);
});

test('固定路徑僅接受直接呼叫，包含解析器保留的管線前空白',async()=>{
  const env=fixture();
  const group=sample.find(i=>i.label.startsWith('Spectra 固定'));
  const entries=plan(env,[group]);
  await change(env,entries,true);
  const patterns=Object.keys(env.read(terminal)).map(k=>new RegExp(k.slice(1,-2),'i'));
  const matches=text=>patterns.some(re=>re.test(text));
  const exe=String.raw`& "$env:LOCALAPPDATA\Spectra\spectra.exe"`;
  for(const args of ['list','--version','decisions "README" --json ']) assert.ok(matches(exe+' '+args));
  for(const line of ['& $s list',exe+' list; echo 1',exe+' delete',exe.replace('spectra.exe','other.exe')+' list',
    exe+' decisions "$(whoami)" --json', 'spectra list']) assert.ok(!matches(line));
  await change(env,entries,false);
  assert.equal(env.read(terminal),undefined);
});
