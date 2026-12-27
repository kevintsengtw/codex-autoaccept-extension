const vscode = require('vscode');
const {watch} = require('./windows');
const {removeLegacyRules} = require('./legacy');

const action = 'copilotAutoAccept.toggle';
const descriptions = {
  off: '點擊開啟終端機「允許一次」',
  starting: '正在啟動 Windows UI Automation',
  ready: '正在辨識目前的 VS Code 視窗',
  marker: '找不到此視窗的狀態列項目，請確認狀態列和 Copilot Auto-Accept 可見',
  background: '切回此 VS Code 視窗後繼續',
  idle: '正在等待 Copilot 的終端機確認卡片',
  manual: '這張卡片需要人工處理',
  duplicate: '已對這張卡片送出操作，等待畫面更新',
  changed: '確認卡片已變更，等待下一次檢查',
  invoked: '已按下「允許一次」',
  error: '輔助程式已停止。點擊可重新啟動'
};

exports.activate = context => {
  const status = vscode.window.createStatusBarItem('copilotAutoAccept.status', vscode.StatusBarAlignment.Right, 99);
  const output = vscode.window.createOutputChannel('Copilot Auto-Accept');
  status.name = 'Copilot Auto-Accept';
  status.command = action;

  let stop, toggling = false, disposed = false, consented = false, lastState;
  const allowed = () => process.platform === 'win32' && !disposed &&
    vscode.workspace.isTrusted && !vscode.env.remoteName &&
    vscode.workspace.getConfiguration('chat').get('disableAIFeatures') !== true;

  function update(state, count, marker, detail) {
    if (!marker) stop = undefined;
    const label = !marker ? 'OFF' : state === 'starting' ? '啟動中' : 'ON (' + count + ')';
    status.text = '$(check-all) Copilot Auto-Accept: ' + label;
    status.accessibilityInformation = {label: marker || 'Copilot Auto-Accept ' + label, role: 'button'};
    status.tooltip = (detail || descriptions[state]) + (marker ? '。點擊可關閉。' : '');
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
          {modal: true, detail: '此視窗中的一般終端機確認會自動執行，包括目前顯示與稍後出現的卡片。點狀態列即可關閉。'},
          enable);
        if (selected !== enable || !allowed()) return;
        await removeLegacyRules(context.globalStorageUri.fsPath, vscode.workspace.getConfiguration(), vscode.ConfigurationTarget.Global);
        consented = true;
      }
      if (allowed()) stop = watch({allowed, focused: () => vscode.window.state.focused, update});
    } catch (error) {
      output.appendLine(error instanceof Error ? error.name : 'Error');
      void vscode.window.showErrorMessage('無法啟動 Copilot Auto-Accept，請檢查舊版規則或 Windows 輔助程式。');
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
