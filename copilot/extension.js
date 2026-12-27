const vscode = require('vscode');
const fs = require('node:fs');
const path = require('node:path');
const {terminal, edits, candidates, blockers, plan, change} = require('./rules');
const sessions = require('./session');
const windows = require('./windows');
const policyCommand = 'workbench.action.showPolicyDiagnostics';
const prefix = 'copilotAutoAccept.';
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
const yes = value => value === true ? '開啟' : value === false ? '關閉' : '無法判定';
const groupName = group => group === terminal ? '終端機' : '檔案編輯';

function copilotVersion() {
  const ext = vscode.extensions.getExtension('GitHub.copilot-chat');
  if (ext) return ext.packageJSON.version + (ext.isActive ? ' 已啟動' : ' 尚未啟動');
  // The bundled extension can be absent from this host's extension list.
  try {
    const file = path.join(vscode.env.appRoot, 'extensions', 'copilot', 'package.json');
    const pkg = JSON.parse(fs.readFileSync(file,'utf8'));
    if (pkg.publisher === 'GitHub' && pkg.name === 'copilot-chat') {
      return '內建版本 ' + pkg.version + '，目前擴充主機未列出，啟用狀態未知';
    }
  } catch { /* Older versions may only have a Marketplace installation. */ }
  return '目前擴充主機未列出，請檢查安裝與啟用狀態';
}

async function diagnostics(state, version, cardState) {
  const native = (await vscode.commands.getCommands(true)).includes(policyCommand);
  const eligibility = env.get('chat.tools.eligibleForAutoApproval');
  const approval = env.get('chat.defaultConfiguration')?.approvals;
  const localApp = process.platform === 'win32' && process.env.LOCALAPPDATA;
  const spectraFile = localApp && path.join(localApp, 'Spectra', 'spectra.exe');
  const commands = await vscode.commands.getCommands(false);
  const limits = sessions.restrictions(env);
  const lines = [
    'Copilot Auto-Accept ' + version + ' ｜ ' + state,
    'VS Code ' + vscode.version + ' ｜ ' + process.platform + ' ' + process.arch + ' ｜ ' + vscode.env.language,
    'GitHub.copilot-chat ｜ ' + copilotVersion(),
    'Spectra 固定路徑 ｜ ' + (!spectraFile ? '不適用或位置未知' :
      fs.statSync(spectraFile,{throwIfNoEntry:false})?.isFile() ? '檔案存在，尚未執行或驗證來源' : '找不到檔案，請確認安裝位置'),
    '工作區信任 ｜ ' + yes(env.trusted),
    '本機資料夾 ｜ ' + (env.local ? '是' : '否，請檢查是否為空白視窗、遠端或虛擬工作區'),
    '', '目前生效的設定（包含預設值、個人設定與管理政策的影響）',
    '停用 AI 功能 ｜ ' + yes(env.get('chat.disableAIFeatures')),
    'Agent 模式 ｜ ' + yes(env.get('chat.agent.enabled')),
    '新 Copilot 工作階段預設權限 ｜ ' + ({manual:'手動權限', assisted:'輔助權限', allowAll:'全部允許'}[approval] || '無法判定'),
    '全域核准 ChatToolsAutoApprove ｜ ' + yes(env.get('chat.tools.global.autoApprove')),
    '終端機規則 ChatToolsTerminalEnableAutoApprove ｜ ' + yes(env.get('chat.tools.terminal.enableAutoApprove')),
    '工具限制 ChatToolsEligibleForAutoApproval ｜ ' + (eligibility ? Object.values(eligibility).filter(x=>x===false).length + ' 項設為 false' : '無法判定'),
    '掛鉤 ChatHooks ｜ ' + yes(env.get('chat.useHooks')) + '',
    '僅允許受管理掛鉤 ｜ ' + yes(env.get('chat.hooks.allowManagedOnly')),
    '接受工具命令 ｜ ' + (commands.includes('workbench.action.chat.acceptTool') ? '可見，無法指定唯一請求，未呼叫' : '未列出'),
    'Windows 前景核准 ｜ ' + windows.descriptions[cardState],
    '前景核准限制 ｜ ' + (process.platform!=='win32' ? '只支援 Windows 桌面本機視窗' : windows.restrictions(env).join('、') || '未偵測到已知限制，仍需遵守公司政策'),
    '工作階段掛鉤 ｜ ' + (limits.length ? limits.join('、') : '可嘗試，須確認實際收到事件'),
    'Node.js 常用位置 ｜ ' + (sessions.nodePath() ? '已找到' : '啟用時請指定 node 執行檔'),
    '原生政策診斷 ｜ ' + (native ? '可從本套件選單開啟' : '此版本未提供，請在設定搜尋 @policy'),
    '', '本套件新增規則的條件'
  ];
  for (const key of [terminal, edits]) {
    lines.push(groupName(key) + ' ｜ ' + (blockers(env,key).join('、') || '可嘗試，需實測確認') +
      ' ｜ 使用者規則 ' + Object.keys(env.read(key) || {}).length + ' 項');
  }
  lines.push('', '設定值無法單獨證明公司是否鎖定。請核對原生政策診斷與設定中的管理標示。',
    '未檢查登入、方案、額度或目前聊天的權限。規則由 VS Code 評估，仍可能要求確認。',
    '原生報告可能含公司或帳號資訊，請先遮蔽再分享。');
  const doc = await vscode.workspace.openTextDocument({content:lines.join('\n'),language:'plaintext'});
  await vscode.window.showTextDocument(doc);
}

exports.activate = context => {
  const log = vscode.window.createOutputChannel('Copilot Auto-Accept');
  const status = vscode.window.createStatusBarItem('copilotAutoAccept.status',vscode.StatusBarAlignment.Right,99);
  const dir = context.globalStorageUri.fsPath;
  const file = path.join(dir, 'managed-rules.json');
  const ledger = () => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8')) : [];
  const record = msg => log.appendLine(new Date().toISOString() + ' ' + msg);
  function state() {
    try {
      const entries = ledger();
      if (!entries.length) return 'OFF';
      return entries.every(({group,keys}) => !blockers(env,group).length &&
        keys.every(k => env.read(group)?.[k] === true && env.get(group)?.[k] === true)) ? 'ON' : '待檢查';
    } catch { return '紀錄異常'; }
  }
  let generation=0;
  let live, starting=false, disposed=false, expiry, bound=false, count=0, previewMode=false;
  const sessionState=()=>!live?'OFF':(previewMode?'預覽':'自動')+(bound?' '+count:' 待綁定');
  let stopCards, acknowledged=false, switching=false, cardState='off', attempts=0, marker;
  const onWindows=process.platform==='win32';
  function refresh() {
    const label=!marker?(['off','tested'].includes(cardState)?'OFF':'OFF · 未完成'):cardState==='marker'?'找不到視窗':['starting','ready'].includes(cardState)?'辨識中':
      cardState==='background'?'暫停':
      ['title','disabled','buttons','restricted','multiple','scope','complex','unavailable'].includes(cardState)?'ON · 手動':
      cardState==='duplicate'?'ON · 已嘗試':'ON ('+attempts+')';
    const legacy=state()==='OFF'?'':' ｜ 舊規則 '+state();
    status.text = onWindows && !live ? '$(check-all) Copilot Auto-Accept: '+label+legacy :
      '$(checklist) Copilot ' + sessionState() + ' ｜ 規則 ' + state();
    status.accessibilityInformation={label:marker || status.text,role:'button'};
    status.tooltip = 'Copilot Auto-Accept '+context.extension.packageJSON.version+'\n'+
      (onWindows && !live ? windows.descriptions[cardState]+'。點擊切換前景核准。F1 可開啟診斷。' :
        '工作階段與既有規則獨立。數字為掛鉤決策次數。');
  }
  function updateCards(code,n,id,detail='') {
    if(code!==cardState) record('前景核准 ｜ '+windows.descriptions[code]);
    cardState=code; attempts=n; marker=id;
    if(!id) stopCards=undefined;
    refresh();
    if(id || code==='off' || disposed) return;
    if(code==='tested') {
      void vscode.window.showInformationMessage(windows.descriptions[code],{modal:true,detail:'PowerShell 與 UI Automation 已載入。要開始核准，請再次點擊狀態列。'});
      return;
    }
    acknowledged=false;
    if(detail) record(detail);
    void vscode.window.showWarningMessage('Copilot Auto-Accept '+context.extension.packageJSON.version+' 已停止',
      {modal:true,detail:detail || windows.descriptions[code]});
  }
  const stopForeground=()=>stopCards?.();
  async function foreground() {
    if(stopCards) return stopForeground();
    if(live) return stopSession();
    if(switching || starting) return;
    switching=true;
    try {
      if(!onWindows) throw Error('前景核准需要 Windows 桌面版 VS Code。');
      const check=()=>!disposed && !live && windows.restrictions(env).length===0;
      if(!check()) throw Error(windows.restrictions(env).join('、') || '目前無法啟用。');
      let probe=false;
      if(!acknowledged) {
        const yes='啟用前景核准';
        const choice=await vscode.window.showWarningMessage('允許自動按下本視窗終端機卡片的「允許一次」？',
          {modal:true,detail:'包括目前與後續顯示的命令。切換聊天也會生效，可能寫檔、刪檔或傳送資料。套件無法驗證命令內容、聊天身分或所有管理政策。只有在允許自動核准且信任本視窗所有聊天時才開啟。點狀態列可停止。'},'只檢查，不核准',yes);
        probe=choice==='只檢查，不核准';
        if((!probe && choice!==yes) || !check()) return;
        acknowledged=!probe;
      }
      stopCards=windows.watch({probe,allowed:check,focused:()=>vscode.window.state.focused,update:updateCards});
    } finally {switching=false;}
  }
  status.name = 'Copilot Auto-Accept';
  status.command = prefix + (onWindows?'toggle':'menu');
  refresh();
  status.show();
  context.subscriptions.push(status,log,vscode.workspace.onDidChangeConfiguration(refresh),
    vscode.workspace.onDidGrantWorkspaceTrust(refresh),vscode.workspace.onDidChangeWorkspaceFolders(refresh),
    vscode.window.onDidChangeWindowState(refresh));

  function stopSession() {
    generation++;
    const current=live;
    live=undefined;
    clearTimeout(expiry);
    if(!current) return;
    try { current.stop(); record('工作階段已停止'); }
    catch { record('工作階段已停止，請檢查使用者掛鉤是否殘留'); }
    refresh();
  }
  const ready=()=>!disposed && vscode.workspace.workspaceFolders?.length===1 &&
    !sessions.restrictions(env).length;
  context.subscriptions.push({dispose(){disposed=true;stopForeground();stopSession();}},
    vscode.workspace.onDidChangeWorkspaceFolders(()=>{stopForeground();stopSession();}),
    vscode.workspace.onDidChangeConfiguration(()=>{if(live && !ready()) stopSession(); if(stopCards && windows.restrictions(env).length) stopForeground();}));
  async function toggleSession(preview) {
    if(stopCards || switching) throw Error('請先關閉前景核准。');
    if(live) return stopSession();
    if(starting) return;
    starting=true;
    try {
      const workspace=vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
      const epoch=generation;
      const deadline=Date.now()+30*60*1000;
      const allowed=()=>generation===epoch && Date.now()<deadline && ready() && workspace===vscode.workspace.workspaceFolders[0].uri.fsPath;
      if(!workspace || !allowed()) throw Error(sessions.restrictions(env).join('、') || '請開啟單一信任的本機資料夾。');
      const directory=sessions.hooksFolder();
      let node=sessions.nodePath();
      if(!node) {
        const selection=await vscode.window.showOpenDialog({canSelectMany:false,title:'指定信任的 Node.js 18+ 執行檔（node 或 node.exe）'});
        if(!selection) return;
        node=selection[0].fsPath;
        if(!/^node(?:\.exe)?$/i.test(path.basename(node))) throw Error('需要 Node.js。');
      }
      const action=preview?'啟動預覽':'啟動工作階段';
      const warning=preview?'僅計數，不傳回允許。':'綁定後可連續執行任意 PowerShell 或 Bash 程式碼，包括寫檔和對外操作。風險比對可能漏判。只限公司允許自動核准的環境。';
      if(await vscode.window.showWarningMessage('啟用 30 分鐘的 Copilot 工作階段掛鉤？',
        {modal:true,detail:warning+'\n暫時在 '+directory+' 新增掛鉤。其他 Copilot 工作階段也可能呼叫本機程式，僅綁定的資料夾與工作階段可取得決策。\n'+node+'\n'+workspace},action)!==action) return;
      previewMode=preview; bound=false; count=0;
      const notify=event=>{
        if(event==='bound') bound=true;
        if(['allow','preview'].includes(event)) count++;
        record(({bound:'已綁定單一工作階段',allow:'傳回單次允許',preview:'預覽命中，保留原流程',review:'需審閱，保留原流程'})[event]);
        refresh();
      };
      live=await sessions.start({directory,storage:dir,workspace,node,preview,allowed,notify});
      expiry=setTimeout(stopSession,Math.max(0,deadline-Date.now()));
      record('等待工作階段綁定');
      refresh();
      const prompt='CAA-'+live.code+' 請只執行一次 git status，回報結果。';
      const copy='複製綁定提示詞';
      const answer=await vscode.window.showInformationMessage('請在新的本機 Copilot 聊天送出以下文字',
        {modal:true,detail:prompt+'\n\n等待狀態列從「待綁定」變成數字。若無變化，查看 /hooks，請勿假設已啟用。'},copy);
      if(answer!==copy || !live) return stopSession();
      await vscode.env.clipboard.writeText(prompt);
    } catch(e) {stopSession();throw e;}
    finally {starting=false;}
  }

  async function select(preview) {
    const choices = candidates(env.read(prefix+'testCommands'),env.read(prefix+'fileNames'));
    const selected = await vscode.window.showQuickPick(choices.map(item => ({
      ...item,description:groupName(item.group),detail:'detail' in item ? item.detail : (item.group===terminal ? '比對單一子命令，建置與測試可執行專案程式碼' : '各工作區同名檔案，仍受系統限制')
    })), {canPickMany:true, title:preview ? '預覽候選規則，不寫入設定' : '勾選要自動核准的規則，按 Enter 繼續',
      placeHolder:'可在使用者設定 copilotAutoAccept 新增候選項目'});
    if (!selected?.length) return;
    const detail = selected.map(i=>'keys' in i ? i.label+'\n'+i.keys.join('\n') : groupName(i.group)+'  '+i.key).join('\n');
    if (preview) {
      let result = '可以嘗試加入';
      try { plan(env,selected); } catch(e) { result = e.message; }
      await vscode.window.showInformationMessage('預覽規則（未寫入）',{modal:true,detail:detail+'\n\n'+result+'。無法模擬 Agent 的最終判斷。'});
      return;
    }
    plan(env,selected);
    const action = '加入規則';
    if (await vscode.window.showWarningMessage('要在此 VS Code 使用者設定檔加入核准規則嗎？',
      {modal:true,detail:detail+'\n\n適用於共用這些設定的工作區與其他 Agent，可能透過設定同步傳到其他電腦。測試、建置或修改專案檔可執行程式碼。重新啟動後規則仍有效，解除安裝前請先切到 OFF。'},action) !== action) return;
    const entries = plan(env,selected);
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(file, JSON.stringify(entries),{flag:'wx',mode:0o600});
    const attempted = [];
    try { await change(env,entries,true,attempted); }
    catch(e) {
      await change(env,attempted,false);
      fs.unlinkSync(file);
      throw e;
    }
    record('已加入 ' + entries.flatMap(e=>e.keys).length + ' 條使用者規則');
  }
  let busy = false;
  async function toggle() {
    if (busy) return;
    busy = true;
    try {
      const entries = ledger();
      if (!entries.length) return await select(false);
      const action = '移除規則';
      const detail = entries.flatMap(e=>e.keys).join('\n')+'\n\n只移除上列仍為 true 的規則。其他設定與工作階段核准會保留。';
      if (await vscode.window.showInformationMessage('關閉本套件的自動核准？',{modal:true,detail},action) !== action) return;
      if (JSON.stringify(ledger()) !== JSON.stringify(entries)) throw Error('其他視窗已變更規則，請重試。');
      await change(env,entries,false);
      fs.unlinkSync(file);
      record('已移除本套件的規則');
    } finally { busy=false; refresh(); }
  }
  const actions = {
    session:()=>toggleSession(false), observe:()=>toggleSession(true), stop:()=>{stopForeground();stopSession();},
    spectraHelp:async()=>{
      const prompt = String.raw`請在 Windows PowerShell 只執行一次 & "$env:LOCALAPPDATA\Spectra\spectra.exe" list 並回報結果。請直接使用這個路徑，不要設定變數、串接其他指令或修改 PATH。若檔案不存在，請停止並告訴我。`;
      const action = '複製提示詞';
      if (await vscode.window.showInformationMessage('測試 Spectra 固定路徑',
        {modal:true,detail:'先確認診斷顯示檔案存在，且信任該執行檔，再勾選固定路徑規則。變數賦值可能觸發手動核准。以下文字可貼到新聊天。\n\n'+prompt},action) === action) {
        await vscode.env.clipboard.writeText(prompt);
      }
    },
    showRules:async()=>{
      const keys=ledger().flatMap(e=>e.keys);
      await vscode.window.showInformationMessage('本套件管理的規則（'+keys.length+' 條）',
        {modal:true,detail:(keys.join('\n') || '尚未加入規則。')+'\n\n分號和管線可能分成多個子命令。若有未涵蓋的操作、政策要求或解析限制，仍會詢問。要重選請先關閉再開啟。'});
    },
    toggle:onWindows?foreground:toggle, rules:toggle, preview:()=>select(true), log:()=>log.show(),
    diagnose:()=>diagnostics(sessionState()+' ｜ 規則 '+state(),context.extension.packageJSON.version,cardState),
    policy:async()=> (await vscode.commands.getCommands(true)).includes(policyCommand)
      ? vscode.commands.executeCommand(policyCommand) : vscode.commands.executeCommand('workbench.action.openSettings','@policy'),
    menu:async()=>{
      const item = await vscode.window.showQuickPick([
        ...(live?[{label:'立即停止工作階段',id:'stop'}]:[
          {label:'啟動單一工作階段自動核准',id:'session'},
          {label:'工作階段預覽（不核准）',id:'observe'}]),
        {label:'環境與公司政策診斷',id:'diagnose'},
        {label:state()==='OFF'?'開啟並選取規則':'關閉並移除規則',id:'rules'},
        {label:'測試 Spectra 固定路徑（複製提示詞）',id:'spectraHelp'},
        {label:'查看本套件管理的規則',id:'showRules'},
        {label:'預覽規則（Dry Run）',id:'preview'},
        {label:'開啟 VS Code 原生政策診斷',id:'policy'},
        {label:'顯示操作紀錄',id:'log'}
      ],{title:'Copilot Auto-Accept ｜ '+sessionState()+' ｜ 規則 '+state()});
      if(item) return actions[item.id]();
    }
  };
  for(const [id,action] of Object.entries(actions)) {
    context.subscriptions.push(vscode.commands.registerCommand(prefix+id,async()=>{
      try { await action(); }
      catch(e) {
        record('操作未完成 ｜ '+id+' ｜ '+state());
        void vscode.window.showErrorMessage('Copilot Auto-Accept 操作未完成。'+e.message+' 請檢查設定及診斷。');
      }
    }));
  }
};
