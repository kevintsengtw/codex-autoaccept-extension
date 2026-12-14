const {evaluate} = require('./policy');
const COMMANDS = new Set(['item/commandExecution/requestApproval', 'execCommandApproval']);
const FILES = new Set(['item/fileChange/requestApproval', 'applyPatchApproval']);
function decision(request, settings) {
  if (settings.configurationError || !settings.enabled || !settings.guiEnabled) return null;
  const command = COMMANDS.has(request.method), file = FILES.has(request.method);
  if (!command && !file) return null; // permissions, MCP, user input stay interactive
  if (file && !settings.approveFileChanges) return null;
  const p = request.params;
  if (!p || request.id == null) return null;
  if (command && p.kind != null && p.kind !== 'command') return {respond: false, reason: 'manual approval kind'};
  if (command && (typeof p.command !== 'string' && !Array.isArray(p.command))) return {respond: false, reason: 'missing command'};
  const text = command ? (Array.isArray(p.command) ? p.command.join(' ') : p.command) : JSON.stringify(p);
  if (command && !text.trim()) return {respond: false, reason: 'missing command'};
  if (command && p.availableDecisions != null && (!Array.isArray(p.availableDecisions) || !p.availableDecisions.includes('accept'))) {
    return {respond: false, reason: 'one-time approval unavailable'};
  }
  const outcome = evaluate(text, settings);
  if (!outcome.allow || settings.dryRun) return {respond: false, reason: settings.dryRun ? 'dry run' : outcome.reason};
  const modern = request.method.startsWith('item/');
  return {respond: true, result: {decision: modern ? 'accept' : 'approved'}};
}
module.exports = {decision};
