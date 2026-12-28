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
    internal static readonly string[] Carousels = { "工具確認浮動切換", "Tool confirmation carousel" };
    static readonly Regex Dialog = new Regex(
        @"^(?:聊天確認對話方塊|Chat Confirmation Dialog)\s+", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    static readonly Regex Title = new Regex(
        @"^(?:在終端機(?:中)?執行|Run in terminal)\s*(?:[:：]|\s*[?？](?:\s|$))",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    // VS Code's Button exposes the tooltip (including its keybinding) as its accessible name.
    const string Chord = @"(?:(?:Ctrl|Alt|Shift|Win|Meta|Windows|Control)\+)+(?:[^\s()+]|\+|F(?:[1-9]|1[0-9]|2[0-4])|Enter|Space|Tab|Escape|Esc|Backspace|Delete|Home|End|Insert|PageUp|PageDown|Left(?:Arrow)?|Right(?:Arrow)?|Up(?:Arrow)?|Down(?:Arrow)?)";
    static readonly Regex Shortcut = new Regex(
        @"\s+\(" + Chord + @"(?:\s+" + Chord + @")?\)$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    static readonly string[] Skip = {
        "跳過", "略過", "Skip", "繼續而不執行此工具", "繼續執行而不執行此命令",
        "Proceed without running this tool", "Proceed without executing this command"
    };
    // The carousel's close button can be named "Skip All" even when it has one item.
    static readonly string[] MultiCardControls = {
        "全部允許", "上一個", "下一個", "上一步", "下一步",
        "Allow All", "Previous", "Next", "Previous confirmation", "Next confirmation"
    };
    static readonly Regex Restricted = new Regex(
        @"^(?:沙箱不足|不受限制的網路存取|在沙箱外執行|組織要求|需要系統管理權限|權限提升|Sandbox insufficient|Unrestricted network access|Run (?:in terminal )?outside the sandbox|Organization requires|Administrator approval|Elevation required)(?:\b|[:：?？]|$)",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    static string ButtonLabel(string name) => Shortcut.Replace(name.Trim(), "");
    internal static bool IsDialog(string name) => Dialog.IsMatch(name);
    internal static bool IsOnce(string name)
    {
        string label = ButtonLabel(name);
        return label == "允許一次" || string.Equals(label, "Allow Once", StringComparison.OrdinalIgnoreCase);
    }

    internal static string Choose(string dialog, bool isCarouselRoot, IReadOnlyList<CardNode> nodes, out int buttonIndex)
    {
        buttonIndex = -1;
        var buttons = Enumerable.Range(0, nodes.Count).Where(index => nodes[index].Button).ToArray();
        // VS Code mounts only the active card in the carousel. The surrounding controls
        // describe the queue; the card's own Allow Once remains the only eligible action.
        if (!isCarouselRoot && buttons.Any(index =>
            MultiCardControls.Contains(ButtonLabel(nodes[index].Name), StringComparer.OrdinalIgnoreCase)))
            return "card-batch";
        string title = dialog == null ? null : Dialog.Replace(dialog, "");
        var texts = nodes.Where(node => !node.Button && !IsDialog(node.Name));
        if ((title != null && Restricted.IsMatch(title)) || texts.Any(node => Restricted.IsMatch(node.Name)))
            return "card-restricted";
        if (title != null ? !Title.IsMatch(title) : !texts.Any(node => Title.IsMatch(node.Name)))
            return "card-title";
        var once = buttons.Where(index => IsOnce(nodes[index].Name)).ToArray();
        var skip = buttons.Where(index => Skip.Contains(ButtonLabel(nodes[index].Name), StringComparer.OrdinalIgnoreCase)).ToArray();
        if (once.Length != 1 || skip.Length == 0) return "button-missing";
        if (!nodes[once[0]].Enabled || !skip.Any(index => nodes[index].Enabled)) return "button-disabled";
        buttonIndex = once[0];
        return "candidate";
    }
}
