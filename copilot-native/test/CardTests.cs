using System;
using System.Linq;

static CardNode Text(string name) => new CardNode {Name = name};
static CardNode Button(string name, bool enabled = true) => new CardNode {Name = name, Button = true, Enabled = enabled};
static void Check(string expected, params CardNode[] nodes)
{
    var result = Card.Choose(nodes, out var index);
    if (result != expected || (result == "candidate" && !Card.IsOnce(nodes[index].Name)))
        throw new Exception($"Expected {expected}, got {result}.");
}

var terminal = Text("在終端機中執行: Verify project");
var once = Button("允許一次");
var skip = Button("跳過");
Check("candidate", skip, terminal, Text("foreach ($file in $files) { Get-Content $file }"), once, skip);
Check("candidate", Text("Run in terminal: List changes"), Text("& $tool list --parked"), Button("Allow Once"), Button("Skip"));
Check("manual", terminal, once, once, skip);
Check("manual", terminal, Button("允許一次", false), skip);
Check("manual", terminal, Button("允許至工作階段結束"), skip);
Check("manual", terminal, once, skip, Button("下一步"));
Check("manual", terminal, once, skip, Button("全部允許"));
Check("manual", terminal, Text("在沙箱外執行"), once, skip);
Check("manual", Text("Run external tool: Read URL"), once, skip);
Console.WriteLine("9 tests passed");
