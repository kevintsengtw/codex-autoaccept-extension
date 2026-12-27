# Windows PowerShell 5.1. Keep the UTF-8 BOM for Traditional Chinese.
$ErrorActionPreference = 'Stop'

function Select-TerminalCard($Nodes) {
    $buttons = @($Nodes | Where-Object { $_.Kind -eq 'Button' })
    $once = @($buttons | Where-Object { $_.Name -cmatch '^(允許一次|Allow Once|Allow once)$' })
    $skip = @($buttons | Where-Object { $_.Name -cmatch '^(跳過|略過|Skip)$' })
    if (@($buttons | Where-Object { $_.Name -match '^(全部允許|全部略過|上一個|下一個|上一步|下一步|Allow All|Skip All|Previous|Next)$' }).Count) { return 'multiple' }
    if ($once.Count -ne 1 -or $skip.Count -ne 1) { return 'buttons' }
    if (!$once[0].Enabled -or !$skip[0].Enabled) { return 'disabled' }
    if (@($Nodes | Where-Object { $_.Name -match '沙箱|沙盒|組織要求|系統管理員|sandbox|organization requires|administrator approval' }).Count) { return 'restricted' }
    # Only the ordinary Copilot terminal intention title. Exclude generic tool,
    # external folder, URL, MCP, post-execution and permission escalation cards.
    $titles = @($Nodes | Where-Object { $_.Kind -eq 'Text' -and $_.Name -cmatch '^(在終端機中執行|Run in terminal)\s*[:：]' })
    if ($titles.Count -ne 1) { return 'title' }
    $firstText = $Nodes | Where-Object { $_.Kind -eq 'Text' -and $_.Name } | Select-Object -First 1
    if ($titles[0] -ne $firstText) { return 'title' }
    return $once[0]
}

function Get-NodeId($Element) {
    $id = $Element.GetRuntimeId()
    if (!$id -or $id.Length -lt 2) { throw 'No runtime id' }
    return $id -join '.'
}

function Read-TerminalCard {
    $hwnd = [CaaWindow]::GetForegroundWindow()
    if ($hwnd -eq [IntPtr]::Zero) { return 'background' }
    if ($script:window -and $hwnd -ne $script:window) { return 'background' }
    $root = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd)
    if (!$root -or $root.Current.IsOffscreen) { return 'background' }
    if ((Get-Process -Id $root.Current.ProcessId).ProcessName -notin @('Code','Code - Insiders')) { return 'background' }
    $scope = [System.Windows.Automation.TreeScope]::Descendants
    $name = [System.Windows.Automation.AutomationElement]::NameProperty
    $mark = [System.Windows.Automation.PropertyCondition]::new($name, $Marker)
    $anchor = $root.FindFirst($scope,$mark)
    if (!$anchor -or $anchor.Current.IsOffscreen) { return 'marker' }
    $script:window = $hwnd
    $filter = [System.Windows.Automation.OrCondition]::new(
        [System.Windows.Automation.PropertyCondition]::new($name,'工具確認浮動切換'),
        [System.Windows.Automation.PropertyCondition]::new($name,'Tool confirmation carousel'))
    $groups = @($root.FindAll($scope,$filter) | Where-Object {
        !$_.Current.IsOffscreen -and $_.Current.ControlType -eq [System.Windows.Automation.ControlType]::Group
    })
    if (!$groups.Count) { return 'idle' }
    if ($groups.Count -ne 1) { return 'multiple' }
    $group = $groups[0]
    # A chat carousel belongs to the workbench, never a nested webview document.
    $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
    $parent = $group
    $docs = 0
    for ($i=0; $i -lt 48; $i++) {
        $parent = $walker.GetParent($parent)
        if (!$parent) { return 'scope' }
        if ([System.Windows.Automation.Automation]::Compare($parent,$root)) { break }
        if ($parent.Current.ControlType -eq [System.Windows.Automation.ControlType]::Document) { $docs++ }
    }
    if ($i -ge 48 -or $docs -gt 1) { return 'scope' }
    $all = $group.FindAll($scope,[System.Windows.Automation.Condition]::TrueCondition)
    if ($all.Count -gt 600) { return 'complex' }
    $nodes = @(foreach ($item in $all) {
        $props = $item.Current
        if ($props.IsOffscreen) { continue }
        $kind = $props.ControlType.ProgrammaticName.Split('.')[-1]
        if ($kind -notin @('Button','Text')) { continue }
        [pscustomobject]@{ Kind=$kind; Name=([string]$props.Name).Trim(); Enabled=$props.IsEnabled; Element=$item }
    })
    $button = Select-TerminalCard $nodes
    if ($button -is [string]) { return $button }
    $id = (Get-NodeId $group) + '/' + (Get-NodeId $button.Element)
    return [pscustomobject]@{ Id=$id; Button=$button.Element; Window=$hwnd }
}

function Invoke-CheckedCard($First, $Again, $Seen) {
    if ($Again -is [string] -or $Again.Id -cne $First.Id -or $Again.Window -ne $First.Window) { return 'changed' }
    if (!$Seen.Add($First.Id)) { return 'duplicate' }
    try { Invoke-OnceButton $Again; return 'invoked' } catch { return 'unknown' }
}

function Invoke-OnceButton($Card) {
    $pattern = $Card.Button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
    $props = $Card.Button.Current
    if (!$props.IsEnabled -or $props.IsOffscreen -or $props.Name.Trim() -cnotmatch '^(允許一次|Allow Once|Allow once)$') { throw 'Button changed' }
    if ([CaaWindow]::GetForegroundWindow() -ne $Card.Window) { throw 'Window changed' }
    $pattern.Invoke()
}

if ($MyInvocation.InvocationName -eq '.') { return }
$Marker = $args[0]
if ($Marker -cnotmatch '^CAA-[0-9a-f]{24}$') { exit 2 }
[Console]::WriteLine('uia')
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
[Console]::WriteLine('native')
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class CaaWindow { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); }'
[Console]::WriteLine('init')
$seen = [System.Collections.Generic.HashSet[string]]::new()
[Console]::WriteLine('ready')
while ([Console]::ReadLine() -ceq 'scan') {
    try {
        $first = Read-TerminalCard
        if ($first -is [string]) { [Console]::WriteLine($first); continue }
        if ($seen.Contains($first.Id)) { [Console]::WriteLine('duplicate'); continue }
        [Console]::WriteLine('candidate')
        if ([Console]::ReadLine() -cne 'confirm') { break }
        $again = Read-TerminalCard
        $result = Invoke-CheckedCard $first $again $seen
        [Console]::WriteLine($result)
        if ($result -eq 'unknown') { break }
    } catch { [Console]::WriteLine('unavailable') }
}
