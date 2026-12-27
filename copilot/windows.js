const path = require('node:path');
const crypto = require('node:crypto');
const {spawn} = require('node:child_process');
const {createInterface} = require('node:readline');
const {blockers,terminal} = require('./rules');

const descriptions = {
  tested:'啟動檢查通過，未掃描或核准任何請求', starting:'正在載入 Windows UI Automation', ready:'正在確認 VS Code 視窗',
  background:'等待此視窗回到前景', marker:'找不到此視窗的狀態列標記，請確認狀態列可見',
  idle:'已辨識此視窗，找不到可見的工具確認卡片，持續等待', multiple:'多個確認項目，請手動選擇',
  buttons:'找不到唯一的「允許一次」與「跳過」按鈕', disabled:'確認按鈕停用',
  restricted:'沙箱或權限提示，保留人工核准', title:'未辨識一般終端機標題，保留人工核准',
  scope:'無法確認卡片所屬視窗', complex:'卡片過長，保留人工核准',
  candidate:'發現終端機確認，正在重驗', changed:'確認卡片已變更，未操作',
  invoked:'已對「允許一次」送出 Invoke，尚未驗證執行結果', duplicate:'此按鈕已嘗試，不重送',
  unavailable:'無法讀取 Windows UI Automation', unknown:'按鈕結果不明，停止且不重送',
  failed:'Windows 輔助程式無法執行，請檢查 PowerShell、UI Automation 與公司政策',
  timeout:'Windows 輔助程式逾時，已停止', blocked:'核准條件改變，已停止', off:'已停止'
};
// Never echo arbitrary PowerShell output, paths, or terminal text into the UI.
const stages = {
  starting:'P01 啟動 Windows PowerShell 或載入腳本', uia:'P02 載入 UI Automation',
  native:'P03 載入前景視窗 API', init:'P04 初始化按鈕辨識',
  waiting:'P05 等待視窗', scan:'P06 掃描視窗', confirm:'P07 重驗與按鈕操作'
};
function diagnostic(stage, stderr, exit, error) {
  const codes = ['PSSecurityException','UnauthorizedAccess','ConstrainedLanguage',
    'CannotDefineNewType','TypeNotFound','ParserError','FileNotFoundException',
    'CommandNotFoundException','AddTypeCompilerErrors','BadImageFormatException',
    'SecurityError','AccessDenied','IOException','InvalidOperationException','ArgumentException'];
  const known=codes.find(key=>stderr.includes(key));
  const id=['ENOENT','EACCES','EPERM','EPIPE','PROTOCOL','TIMEOUT','UNKNOWN'].includes(error) ? error : '';
  let hint='無法判定原因。請保留這個畫面，無需輸入指令。';
  if(known==='PSSecurityException' || known==='SecurityError')
    hint='PowerShell 回報安全性限制。請由公司 IT 確認是否允許此腳本，不必變更執行原則。';
  else if(id==='ENOENT') hint='找不到 Windows PowerShell 或套件目錄。';
  else if(known==='ConstrainedLanguage' || known==='CannotDefineNewType')
    hint='PowerShell 限制型別載入。請由公司 IT 確認可用的語言模式。';
  else if(stage==='uia') hint='UI Automation 元件未能載入。';
  else if(stage==='native') hint='無法建立前景視窗 API，可能是編譯錯誤或權限限制。';
  else if(id==='EACCES'||id==='EPERM'||known==='UnauthorizedAccess'||known==='AccessDenied')
    hint='存取遭拒，請由公司 IT 核對權限。';
  return [stages[stage] || stages.starting,'錯誤代碼 ｜ '+([known,id].filter(Boolean).join(' / ') || '未提供'),
    '結束碼 ｜ '+(Number.isInteger(exit)?exit:'未提供'),hint].join('\n');
}
function restrictions(env) {
  const reasons=blockers(env,terminal);
  if (env.get('chat.tools.eligibleForAutoApproval') == null) reasons.push('無法確認工具核准限制');
  const cfg=env.inspect(terminal);
  if ([cfg?.globalValue,cfg?.workspaceValue,cfg?.workspaceFolderValue].some(rules=>
    Object.values(rules || {}).some(rule=>rule===false || rule?.approve===false))) {
    reasons.push('偵測到要求人工確認的終端機規則，保留人工核准');
  }
  return reasons;
}
function watch({allowed,focused,update,probe=false,launch=spawn,delay=850}) {
  const marker='CAA-'+crypto.randomBytes(12).toString('hex');
  const executable=path.join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const child=launch(executable,['-NoLogo','-NoProfile','-NonInteractive','-MTA','-File',
    path.join(__dirname,'terminal-card.ps1'),marker],
    {windowsHide:true, cwd:__dirname,stdio:['pipe','pipe','pipe']});
  let active=true, phase='starting', timer, limit, count=0, failures=0;
  let stage="starting", stderr="";
  const lines=createInterface({input:child.stdout});
  function end(reason='off',detail='') {
    if(!active) return;
    active=false;
    clearTimeout(timer);
    clearTimeout(limit);
    lines.close();
    child.kill();
    if(detail) update(reason,count,null,detail);
    else update(reason,count,null);
  }
  function deadline(ms) {
    clearTimeout(limit);
    limit=setTimeout(()=>end('timeout',diagnostic(stage,stderr,null,'TIMEOUT')),ms);
  }
  function send(request) {
    if(!active) return;
    if(!allowed()) return end('blocked');
    if(!focused()) {
      if(request==='confirm') return end('blocked');
      update('background',count,marker);
      timer=setTimeout(()=>send('scan'),delay);
      return;
    }
    phase=stage=request;
    deadline(12000);
    child.stdin.write(request+'\n');
  }
  child.stderr.on('data',chunk=>{
    // Only compare against known ASCII identifiers; tolerate UTF-16 Windows output.
    stderr=(stderr+chunk.toString('latin1').replaceAll('\0','')).slice(-8192);
  });
  for(const stream of [child,child.stdin,child.stdout,child.stderr]) stream.on('error',err=>end('failed',diagnostic(stage,stderr,null,'code' in err ? err.code : 'UNKNOWN')));
  child.on('close',exit=>end('failed',diagnostic(stage,stderr,exit,'')));
  lines.on('line',code=>{
    if(!active) return;
    clearTimeout(limit);
    if(phase==='starting' && ['uia','native','init'].includes(code)) {
      stage=code;
      deadline(18000);
      return;
    }
    if(!Object.hasOwn(descriptions,code) || (phase==='starting')!==(code==='ready'))
      return end('failed',diagnostic(stage,stderr,null,'PROTOCOL'));
    if(probe) return end('tested');
    if(code==='unknown') return end(code);
    if(code==='candidate') {
      if(phase!=='scan') return end('failed');
      update(code,count,marker);
      return send('confirm');
    }
    if(code==='invoked') {
      if(phase!=='confirm') return end('failed');
      count++;
    }
    failures=code==='unavailable'?failures+1:0;
    if(failures>=3) return end('unavailable');
    phase=stage='waiting';
    update(code,count,marker);
    timer=setTimeout(()=>send('scan'),delay);
  });
  update('starting',0,marker);
  deadline(18000);
  return ()=>end();
}
module.exports={watch,restrictions,descriptions,diagnostic};
