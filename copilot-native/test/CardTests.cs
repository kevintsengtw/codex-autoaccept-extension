using System;
using System.Linq;

static CardNode Text(string name) => new CardNode {Name = name};
static CardNode Button(string name, bool enabled = true) => new CardNode {Name = name, Button = true, Enabled = enabled};
static void CheckCard(string expected, string dialog, params CardNode[] nodes)
{
    var result = Card.Choose(dialog, nodes, out var index);
    if (result != expected || (result == "candidate" && !Card.IsOnce(nodes[index].Name)))
        throw new Exception($"Expected {expected}, got {result}.");
}
static void Check(string expected, params CardNode[] nodes) => CheckCard(expected, null, nodes);

var terminal = Text("在終端機中執行: Verify project");
var once = Button("允許一次");
var skip = Button("跳過");
Check("candidate", skip, terminal, Text("foreach ($file in $files) { Get-Content $file }"), once, skip);
Check("candidate", Text("Run in terminal: List changes"), Text("& $tool list --parked"), Button("Allow Once"), Button("Skip"));
Check("button-missing", terminal, once, once, skip);
Check("button-disabled", terminal, Button("允許一次", false), skip);
Check("button-missing", terminal, Button("允許至工作階段結束"), skip);
Check("card-batch", terminal, once, skip, Button("下一步"));
Check("card-batch", terminal, once, skip, Button("全部允許"));
Check("card-restricted", terminal, Text("在沙箱外執行"), once, skip);
Check("card-title", Text("Run external tool: Read URL"), once, skip);
Check("candidate", terminal, Button("允許一次 (Ctrl+Enter)"), Button("繼續而不執行此工具 (Ctrl+Alt+Enter)"));
Check("candidate", Text("Run in terminal?"), Button("Allow Once (Ctrl+K Ctrl+Enter)"), Button("Skip (Ctrl+Alt+Enter)"));
CheckCard("candidate", "聊天確認對話方塊 在終端機中執行? ",
    Button("允許一次 (Ctrl+Enter)"), skip);
CheckCard("candidate", "Chat Confirmation Dialog Run in terminal: List changes",
    Button("Allow Once"), Button("Proceed without running this tool"));
CheckCard("card-title", "Chat Confirmation Dialog Run external tool: Read URL", terminal, once, skip);
CheckCard("card-restricted", "Chat Confirmation Dialog Run in terminal outside the sandbox: Test", terminal, once, skip);
Check("button-missing", terminal, Button("允許一次 (此工作階段)"), skip);
Check("candidate", terminal, Text("Write-Output 'sandbox test'"), once, skip);

// VS Code 1.151.1 labels the carousel's X as Skip All before adding any items.
Check("candidate", Button("全部略過"), terminal, once, skip);
Check("candidate", Button("Skip All"), Text("Run in terminal?"), Button("Allow Once"), Button("Skip"));
Check("button-missing", Button("全部略過"), terminal, once);
Check("card-batch", Button("全部略過"), Button("全部允許"), terminal, once, skip);
Check("card-batch", Button("Skip All"), Button("Previous"), Text("Run in terminal?"), Button("Allow Once"), Button("Skip"));
Console.WriteLine("22 tests passed");
