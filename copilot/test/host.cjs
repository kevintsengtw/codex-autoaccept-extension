// Use only in an isolated VS Code test profile with an empty folder.
const vscode = require('vscode');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
exports.run = async () => {
  const root = __dirname;
  assert.equal(vscode.workspace.workspaceFolders[0].uri.fsPath,path.join(root,'workspace'));
  const ext = vscode.extensions.getExtension('local-tools.copilot-autoaccept');
  assert.equal(ext.extensionPath,path.join(root,'extension'));
  await ext.activate();
  const output = {version:vscode.version,language:vscode.env.language};
  try {
    assert.equal(vscode.env.language,'zh-tw');
    const list = await vscode.commands.getCommands(true);
    for (const {command} of ext.packageJSON.contributes.commands) assert.ok(list.includes(command),command);
    output.policyCommand = list.includes('workbench.action.showPolicyDiagnostics');
    const diagnose = async () => {
      await vscode.commands.executeCommand('copilotAutoAccept.diagnose');
      const report=vscode.window.activeTextEditor.document.getText();
      assert.match(report,/ChatToolsTerminalEnableAutoApprove/);
      assert.match(report,/OFF/);
      await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
      return report;
    };
    output.report = await diagnose();
    const {candidates,plan,change,terminal,edits} = require(path.join(ext.extensionPath,'rules.js'));
    const cfg = () => vscode.workspace.getConfiguration();
    const env = {trusted:vscode.workspace.isTrusted,local:true,
      get:k=>cfg().get(k),read:k=>cfg().inspect(k)?.globalValue,
      write:(k,x)=>cfg().update(k,x,vscode.ConfigurationTarget.Global)};
    const file = path.join(root,'user/User/settings.json');
    const settings = () => JSON.parse(fs.readFileSync(file,'utf8'));
    const before = settings();
    assert.equal(env.read('copilotProbe.guard'),before['copilotProbe.guard']);
    assert.ok(before['copilotProbe.guard']);
    const choices = candidates();
    const entries=plan(env,[choices[0],...choices.filter(item=>item.label.startsWith("Spectra")),choices.at(-1)]);
    try {
      await change(env,entries,true);
      assert.equal(settings()[terminal][choices[0].key],true);
      assert.equal(settings()[edits][choices.at(-1).key],true);
      assert.equal(env.get('chat.tools.global.autoApprove'),false);
      assert.equal(env.get(terminal).rm,false);
    } finally { await change(env,entries,false); }
    assert.deepEqual(settings(),before);
    // Exercise the packaged session component without touching the user's hook folder.
    const api=require(path.join(ext.extensionPath,'session.js'));
    const directory=path.join(root,'test-hooks');
    const live=await api.start({directory,storage:path.join(root,'test-worker'),
      workspace:path.join(root,'workspace'),node:api.nodePath() || process.execPath,
      allowed:()=>true,preview:true,notify:()=>{}});
    const hook=path.join(directory,api.hookName);
    try {
      assert.ok(JSON.parse(fs.readFileSync(hook,'utf8')).hooks.preToolUse.length);
    } finally {live.stop();}
    assert.ok(!fs.existsSync(hook));
    output.sessionCleanup=true;
    output.restored = true;
    output.ok = true;
  } catch(e) { output.error=e.message; throw e; }
  finally {fs.writeFileSync(path.join(root,'host-result.json'),JSON.stringify(output,null,2));}
};
