$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '../terminal-card.ps1')
function Assert-Same($Expected,$Actual) {
    if ($Expected -cne $Actual) { throw "Expected $Expected, got $Actual" }
}
function Node($Kind,$Name,$Enabled=$true) {
    [pscustomobject]@{Kind=$Kind;Name=$Name;Enabled=$Enabled}
}
$sample=@((Node Text '在終端機中執行: 確認變更'),(Node Button '允許一次'),(Node Button '跳過'))
Assert-Same '允許一次' (Select-TerminalCard $sample).Name
Assert-Same 'Allow Once' (Select-TerminalCard @((Node Text 'Run in terminal: test'),(Node Button 'Allow Once'),(Node Button 'Skip'))).Name
Assert-Same 'buttons' (Select-TerminalCard @($sample[0],(Node Button '一律允許'),$sample[2]))
Assert-Same 'disabled' (Select-TerminalCard @($sample[0],(Node Button '允許一次' $false),$sample[2]))
Assert-Same 'title' (Select-TerminalCard @((Node Text '允許工具呼叫?'),$sample[1],$sample[2]))
Assert-Same 'multiple' (Select-TerminalCard ($sample + (Node Button '下一步')))
Assert-Same 'restricted' (Select-TerminalCard ($sample + (Node Text '在沙箱外執行')))
Assert-Same 'buttons' (Select-TerminalCard ($sample + $sample[1]))
$script:invoked=0
function Invoke-OnceButton($Card) { $script:invoked++; if ($Card.Id -eq 'error') { throw 'provider' } }
$seen = [System.Collections.Generic.HashSet[string]]::new()
$a=[pscustomobject]@{Id='A';Window=101}
$b=[pscustomobject]@{Id='B';Window=101}
$c=[pscustomobject]@{Id='C';Window=101}
$d=[pscustomobject]@{Id='A';Window=102}
$err=[pscustomobject]@{Id='error';Window=101}
Assert-Same 'changed' (Invoke-CheckedCard $a $b $seen)
Assert-Same 'changed' (Invoke-CheckedCard $a $d $seen)
Assert-Same 'changed' (Invoke-CheckedCard $a 'idle' $seen)
Assert-Same 0 $script:invoked
foreach($req in @($a,$b,$c)) {
    Assert-Same 'invoked' (Invoke-CheckedCard $req $req $seen)
    Assert-Same 'duplicate' (Invoke-CheckedCard $req $req $seen)
}
Assert-Same 3 $script:invoked
Assert-Same 'unknown' (Invoke-CheckedCard $err $err $seen)
Assert-Same 'duplicate' (Invoke-CheckedCard $err $err $seen)
Assert-Same 4 $script:invoked
Write-Output 'PASS'
