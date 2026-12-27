const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {terminal}=require('../rules');
test('開關、移除舊規則、保留自訂值、政策停用、取消',async()=>{
  const dir=fs.mkdtempSync(path.join(require('os').tmpdir(),'native-switch-'));
  const values={'chat.agent.enabled':true,'chat.tools.global.autoApprove':false,'chat.tools.eligibleForAutoApproval':{},'chat.tools.terminal.enableAutoApprove':true,[terminal]:{other:true}};
  let click,choice='開啟',errors=[],status={show(){}};
  const stub={env:{},ConfigurationTarget:{Global:1},StatusBarAlignment:{Right:1},
    commands:{registerCommand:(_,fn)=>click=fn},
    window:{createStatusBarItem:()=>status,showWarningMessage:async()=>choice,showErrorMessage:e=>errors.push(e)},
    workspace:{isTrusted:true,workspaceFolders:[{uri:{scheme:'file'}}],onDidChangeConfiguration(){},onDidGrantWorkspaceTrust(){},onDidChangeWorkspaceFolders(){},
      getConfiguration:()=>({get:k=>values[k],inspect:k=>({globalValue:values[k]}),update:async(k,v)=>values[k]=v})}};
  const Module=require('node:module'),load=Module._load;
  try{
    Module._load=function(id,...args){return id==='vscode'?stub:load.call(this,id,...args)};
    require('../extension').activate({globalStorageUri:{fsPath:dir},subscriptions:[]});
  }finally{Module._load=load;}
  await click();assert.match(status.text,/ON$/);assert.equal(values[terminal]['/^dotnet +--version$/i'],true);
  values[terminal].added=false;
  await click();assert.match(status.text,/OFF$/);assert.deepEqual(values[terminal],{other:true,added:false});
  choice=undefined;await click();assert.match(status.text,/OFF$/);
  choice='開啟';values['chat.tools.terminal.enableAutoApprove']=false;await click();assert.equal(errors.length,1);
  fs.writeFileSync(path.join(dir,'managed-rules.json'),JSON.stringify([{group:terminal,keys:['old']}]));
  values[terminal].old=true;await click();assert.deepEqual(values[terminal],{other:true,added:false});
  fs.rmdirSync(dir);
});
