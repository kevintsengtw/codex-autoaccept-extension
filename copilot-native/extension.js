const vscode = require('vscode');
const {watch} = require('./windows');
const {version} = require('./package.json');

const action = 'copilotAutoAccept.toggle';
const descriptions = {
  off: 'OFF｜點擊開啟終端機「允許一次」',
  starting: 'S01｜正在啟動 Windows 輔助程式',
  ready: 'S02｜輔助程式已啟動，等待綁定 VS Code 視窗',
  background: 'W01｜請切回此 VS Code 視窗以完成綁定',
  'window-owner': 'W02｜前景視窗不屬於 VS Code',
  'window-tree': 'W03｜讀不到 VS Code 視窗的無障礙樹',
  'window-marker': 'W04｜找不到此視窗的狀態列標記，請確認狀態列可見',
  'window-unavailable': 'W05｜原 VS Code 視窗暫時無法操作，請確認視窗已開啟且未最小化',
  'window-refresh': 'W06｜暫時讀不到背景視窗的新卡片，等待下一次檢查',
  bound: 'W07｜已綁定此 VS Code 視窗，切換焦點後會繼續掃描',
  'card-none': 'C01｜已辨識視窗，等待可見的 Copilot 確認卡片',
  'card-multiple': 'C02｜偵測到多個確認範圍，請人工處理',
  'card-title': 'C03｜已找到確認卡片，未辨識出一般終端機標題',
  'card-restricted': 'C04｜此確認涉及額外權限，請人工處理',
  'card-size': 'C05｜卡片超出掃描範圍，請人工處理',
  'card-scope': 'C06｜無法確認按鈕所屬視窗或控制項識別碼',
  'card-batch': 'C07｜卡片範圍內含批次控制項，請人工處理',
  'button-missing': 'B01｜已找到一般終端機卡片，找不到唯一的「允許一次」或「跳過」',
  'button-disabled': 'B02｜已找到按鈕，但按鈕尚未啟用',
  'button-pattern': 'B03｜「允許一次」未提供 UI Automation Invoke',
  candidate: 'A01｜已找到「允許一次」，正在重驗卡片',
  changed: 'A02｜視窗或卡片已變更，等待下一次檢查',
  attempting: 'A03｜正在向「允許一次」送出 UI Automation Invoke',
  invoked: 'A04｜已送出「允許一次」操作，請看終端機執行結果',
  duplicate: 'A05｜這張卡片已送出過操作，等待畫面更新',
  error: '輔助程式已停止，點擊可重新啟動'
};

exports.activate = context => {
  const status = vscode.window.createStatusBarItem('copilotAutoAccept.status', vscode.StatusBarAlignment.Right, 99);
  const output = vscode.window.createOutputChannel('Copilot Auto-Accept');
  output.appendLine('Copilot Auto-Accept ' + version + '｜VS Code ' + vscode.version + '｜' + vscode.env.language);
  status.name = 'Copilot Auto-Accept';
  status.command = action;

  let stop, toggling = false, disposed = false, consented = false, lastState;
  const allowed = () => process.platform === 'win32' && !disposed &&
    vscode.workspace.isTrusted && !vscode.env.remoteName &&
    vscode.workspace.getConfiguration('chat').get('disableAIFeatures') !== true;

  function update(state, count, marker, detail) {
    if (!marker) stop = undefined;
    const label = marker ? 'ON' : 'OFF';
    status.text = '$(check-all) Copilot Auto-Accept: ' + label;
    status.accessibilityInformation = {label: marker || 'Copilot Auto-Accept ' + label, role: 'button'};
    status.tooltip = (detail || descriptions[state]) + (marker ? '\n已送出操作 ' + count + ' 次。點擊可關閉。' : '');
    if (state !== lastState) output.appendLine(descriptions[state] || state);
    lastState = state;
    if (detail) {
      output.appendLine(detail);
      void vscode.window.showWarningMessage('Copilot Auto-Accept 已停止。' + detail);
    }
  }

  async function toggle() {
    if (stop) return stop();
    if (toggling) return;
    if (!allowed()) {
      void vscode.window.showInformationMessage('請在 Windows 桌面版 VS Code 的受信任本機視窗使用 Copilot Auto-Accept。');
      return;
    }
    toggling = true;
    try {
      if (!consented) {
        const enable = '開啟';
        const selected = await vscode.window.showWarningMessage('開啟 Copilot 終端機的「允許一次」？',
          {modal: true, detail: '此視窗中的一般終端機確認會逐張操作「允許一次」。切到其他視窗後仍會繼續。點狀態列即可關閉。'},
          enable);
        if (selected !== enable || !allowed()) return;
        consented = true;
      }
      if (allowed()) stop = watch({allowed, focused: () => vscode.window.state.focused, update});
    } catch (error) {
      output.appendLine('S01｜Windows 輔助程式啟動失敗。');
      void vscode.window.showErrorMessage('無法啟動 Copilot Auto-Accept，請檢查 Windows 輔助程式。');
    } finally {
      toggling = false;
    }
  }

  function stopIfRestricted() {
    if (!allowed()) stop?.();
  }
  context.subscriptions.push(status, output, vscode.commands.registerCommand(action, toggle),
    vscode.workspace.onDidChangeConfiguration(stopIfRestricted),
    vscode.workspace.onDidChangeWorkspaceFolders(() => stop?.()),
    {dispose() { disposed = true; stop?.(); }});
  update('off', 0);
  status.show();
};
