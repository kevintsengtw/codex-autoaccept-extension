const readme=require('./readme');
const vscode = require('vscode');
const fs = require('node:fs');
const path = require('node:path');
const {terminal, candidates, blockers, plan, change} = require('./rules');
const config = () => vscode.workspace.getConfiguration();
const env = {
  get trusted() { return vscode.workspace.isTrusted; },
  get local() { return !vscode.env.remoteName && !!vscode.workspace.workspaceFolders?.length &&
    vscode.workspace.workspaceFolders.every(f => f.uri.scheme === 'file'); },
  get: key => config().get(key),
  inspect: key => config().inspect(key),
  read: key => config().inspect(key)?.globalValue,
  write: (key, value) => config().update(key, value, vscode.ConfigurationTarget.Global)
};
exports.activate = context => {
  const status = vscode.window.createStatusBarItem('copilotAutoAccept.status',vscode.StatusBarAlignment.Right,99);
  const dir = context.globalStorageUri.fsPath;
  const file = path.join(dir, 'managed-rules.json');
  const ledger = () => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8')) : [];
  function state() {
    try {
      const entries = ledger();
      if (!entries.length) return 'OFF';
      if(!entries.some(e=>e.keys.includes(readme.key))) return '舊規則';
      return entries.every(({group,keys}) => !blockers(env,group).length &&
        keys.every(k => readme.matchesRule(k,env.read(group)?.[k]) && readme.matchesRule(k,env.get(group)?.[k]))) ? 'ON' : '待檢查';
    } catch { return '紀錄異常'; }
  }
  const action='copilotAutoAccept.toggle';
  status.command=action;
  status.name='Copilot Auto-Accept';
  function refresh(){
    const mode=state();
    status.text='Copilot 查詢規則: '+mode;
    status.tooltip=mode==='OFF'?'點擊開啟查詢自動核准':'點擊移除本套件加入的規則。其他設定不變。';
  }
  function prepare(){
    const current=env.get(terminal);
    const eligible=env.get('chat.tools.eligibleForAutoApproval');
    if(!eligible || typeof eligible!=='object') throw Error('無法確認工具核准權限。');
    const blocked=blockers(env,terminal);
    if(blocked.length) throw Error(blocked.join('、'));
    const keys=candidates().flatMap(i=>i.group===terminal && 'keys' in i ? i.keys : [])
      .concat(['/^dotnet +--version$/i','/^git +status(?: +--short)?$/i','/^Get-Location$/i'])
      .concat(readme.key)
      .filter(k=>!Object.hasOwn(current,k) && !Object.hasOwn(env.read(terminal)||{},k));
    if(!keys.includes(readme.key))throw Error('README 查詢規則已由其他設定管理。');
    if(!keys.length) throw Error('已有相同規則，未改動設定。');
    return plan(env,[{group:terminal,keys}]);
  }
  let busy=false;
  async function toggle(){
    if(busy)return;
    busy=true;
    try {
      const old=ledger();
      if(old.length){
        await change(env,old,false);
        fs.unlinkSync(file);
        return;
      }
      const entries=prepare();
      const yes='開啟';
      if(await vscode.window.showWarningMessage('自動核准終端機查詢？',{modal:true,
        detail:'包含 README.md 讀取、搜尋、迴圈統計、切換子目錄、Spectra 查詢、清單篩選、git status、dotnet --version、Get-Location。只在信任這些程式時開啟。使用者規則適用其他工作區，可同步，重啟後保留。解除安裝前請切 OFF。'},yes)!==yes)return;
      if(JSON.stringify(prepare())!==JSON.stringify(entries))throw Error('設定已變更，請重試。');
      fs.mkdirSync(dir,{recursive:true});
      fs.writeFileSync(file,JSON.stringify(entries),{flag:'wx',mode:0o600});
      const attempted=[];
      try{await change(env,entries,true,attempted);}
      catch(error){
        await change(env,attempted,false);
        fs.unlinkSync(file);
        throw error;
      }
    }catch(error){void vscode.window.showErrorMessage('Copilot Auto-Accept 操作未完成。'+error.message);}
    finally{busy=false;refresh();}
  }
  context.subscriptions.push(status,vscode.commands.registerCommand(action,toggle),
    vscode.workspace.onDidChangeConfiguration(refresh),vscode.workspace.onDidGrantWorkspaceTrust(refresh),
    vscode.workspace.onDidChangeWorkspaceFolders(refresh));
  refresh();
  status.show();
};
