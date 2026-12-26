const path = require('node:path');
const crypto = require('node:crypto');
const {spawn} = require('node:child_process');
const {createInterface} = require('node:readline');
const {blockers,terminal} = require('./rules');

const descriptions = {
  starting:'正在載入 Windows UI Automation', ready:'正在確認 VS Code 視窗',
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
function watch({allowed,focused,update,launch=spawn,delay=850}) {
  const marker='CAA-'+crypto.randomBytes(12).toString('hex');
  const executable=path.join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const child=launch(executable,['-NoLogo','-NoProfile','-NonInteractive','-MTA','-File',
    path.join(__dirname,'terminal-card.ps1'),marker],
    {windowsHide:true, cwd:__dirname,stdio:['pipe','pipe','pipe']});
  let active=true, phase='starting', timer, limit, count=0, failures=0;
  const lines=createInterface({input:child.stdout});
  function end(reason='off') {
    if(!active) return;
    active=false;
    clearTimeout(timer);
    clearTimeout(limit);
    lines.close();
    child.kill();
    update(reason,count,null);
  }
  function deadline(ms) {
    clearTimeout(limit);
    limit=setTimeout(()=>end('timeout'),ms);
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
    phase=request;
    deadline(12000);
    child.stdin.write(request+'\n');
  }
  child.stderr.resume(); // No screen text or process diagnostics in logs.
  for(const stream of [child,child.stdin,child.stdout,child.stderr]) stream.on('error',()=>end('failed'));
  child.on('close',()=>end('failed'));
  lines.on('line',code=>{
    if(!active) return;
    clearTimeout(limit);
    if(!Object.hasOwn(descriptions,code) || (phase==='starting')!==(code==='ready')) return end('failed');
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
    phase='waiting';
    update(code,count,marker);
    timer=setTimeout(()=>send('scan'),delay);
  });
  update('starting',0,marker);
  deadline(18000);
  return ()=>end();
}
module.exports={watch,restrictions,descriptions};
