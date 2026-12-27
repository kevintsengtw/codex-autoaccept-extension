using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;

internal sealed class CardNode
{
    public string Name;
    public bool Button;
    public bool Enabled;
}

internal static class Card
{
    internal static readonly string[] Groups = { "工具確認浮動切換", "Tool confirmation carousel" };
    static readonly string[] Skip = { "跳過", "略過", "Skip" };
    static readonly string[] Batch = {
        "全部允許", "全部跳過", "全部略過", "上一個", "下一個", "上一步", "下一步",
        "Allow All", "Skip All", "Previous", "Next", "Previous confirmation", "Next confirmation"
    };
    static readonly Regex Title = new Regex(@"^(?:在終端機(?:中)?執行|Run in terminal)\s*[:：]", RegexOptions.IgnoreCase);
    static readonly Regex Restricted = new Regex(
        @"沙箱|沙盒|組織要求|系統管理員|權限提升|需要系統管理權限|sandbox|organization requires|administrator approval|elevat",
        RegexOptions.IgnoreCase);

    internal static bool IsOnce(string name) =>
        name == "允許一次" || string.Equals(name, "Allow Once", StringComparison.OrdinalIgnoreCase);

    internal static string Choose(IReadOnlyList<CardNode> nodes, out int buttonIndex)
    {
        buttonIndex = -1;
        if (nodes.Any(node => Restricted.IsMatch(node.Name))) return "manual";
        var buttons = Enumerable.Range(0, nodes.Count).Where(index => nodes[index].Button).ToArray();
        if (buttons.Any(index => Batch.Contains(nodes[index].Name, StringComparer.OrdinalIgnoreCase))) return "manual";
        var allow = buttons.Where(index => IsOnce(nodes[index].Name)).ToArray();
        var skip = buttons.Where(index => Skip.Contains(nodes[index].Name, StringComparer.OrdinalIgnoreCase)).ToArray();
        if (allow.Length != 1 || !skip.Any(index => nodes[index].Enabled) || !nodes[allow[0]].Enabled) return "manual";
        if (!nodes.Any(node => !node.Button && Title.IsMatch(node.Name))) return "manual";
        buttonIndex = allow[0];
        return "candidate";
    }
}
