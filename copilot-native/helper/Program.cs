using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Windows.Automation;

internal sealed class Program
{
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();

    readonly Condition anchor;
    IntPtr window;
    readonly HashSet<string> invoked = new HashSet<string>();
    static readonly Condition GroupName = new OrCondition(Card.Groups.Select(name => Named(name)).ToArray());
    static Condition Named(string name) => new PropertyCondition(AutomationElement.NameProperty, name);

    sealed class Candidate
    {
        public IntPtr Window;
        public AutomationElement Button;
        public string Id;
        public string[] Names;
    }

    Program(string label) { anchor = Named(label); }

    [MTAThread]
    static int Main(string[] args)
    {
        if (args.Length != 1 || !Regex.IsMatch(args[0], @"\ACAA-[a-f0-9]{24}\z")) return 2;
        try { new Program(args[0]).Run(); }
        catch (Exception error)
        {
            // Keep command text, UI element names and local paths out of diagnostics.
            Console.Error.WriteLine("0x" + error.HResult.ToString("X8", CultureInfo.InvariantCulture));
            return 1;
        }
        return 0;
    }

    void Run()
    {
        Console.WriteLine("ready");
        while (Console.ReadLine() == "scan")
        {
            Candidate first;
            string state = TryRead(out first);
            if (state == "idle") invoked.Clear();
            if (first == null || invoked.Contains(first.Id))
            {
                Console.WriteLine(first == null ? state : "duplicate");
                continue;
            }

            Console.WriteLine("candidate");
            if (Console.ReadLine() != "confirm") return;
            Candidate current;
            TryRead(out current);
            if (current == null || first.Window != current.Window || first.Id != current.Id ||
                !first.Names.SequenceEqual(current.Names))
            {
                Console.WriteLine("changed");
                continue;
            }

            object pattern;
            if (!current.Button.TryGetCurrentPattern(InvokePattern.Pattern, out pattern))
            {
                Console.WriteLine("manual");
                continue;
            }
            var properties = current.Button.Current;
            if (!properties.IsEnabled || properties.IsOffscreen || !Card.IsOnce((properties.Name ?? "").Trim()) ||
                GetForegroundWindow() != current.Window)
            {
                Console.WriteLine("changed");
                continue;
            }
            invoked.Add(current.Id);
            ((InvokePattern)pattern).Invoke();
            Console.WriteLine("invoked");
        }
    }

    string TryRead(out Candidate candidate)
    {
        candidate = null;
        try { return Read(out candidate); }
        catch (ElementNotAvailableException) { return "changed"; }
    }

    string Read(out Candidate candidate)
    {
        candidate = null;
        var foreground = GetForegroundWindow();
        if (foreground == IntPtr.Zero || (window != IntPtr.Zero && window != foreground)) return "background";
        var root = AutomationElement.FromHandle(foreground);
        if (root == null || root.Current.IsOffscreen) return "background";
        using (var process = Process.GetProcessById(root.Current.ProcessId))
        {
            if (process.ProcessName != "Code" && process.ProcessName != "Code - Insiders") return "background";
        }
        var marker = root.FindFirst(TreeScope.Descendants, anchor);
        if (marker == null || marker.Current.IsOffscreen) return "marker";
        window = foreground;

        var groups = root.FindAll(TreeScope.Descendants, GroupName).Cast<AutomationElement>()
            .Where(element => !element.Current.IsOffscreen && element.Current.ControlType == ControlType.Group)
            .ToArray();
        if (groups.Length == 0) return "idle";
        if (groups.Length != 1 || !BelongsToWorkbench(groups[0], root)) return "manual";
        var subtree = groups[0].FindAll(TreeScope.Descendants, Condition.TrueCondition);
        if (subtree.Count > 600) return "manual";

        var nodes = new List<CardNode>();
        var elements = new List<AutomationElement>();
        foreach (AutomationElement element in subtree)
        {
            var properties = element.Current;
            if (properties.IsOffscreen) continue;
            var type = properties.ControlType;
            if (type != ControlType.Text && type != ControlType.Button && type != ControlType.Header &&
                type != ControlType.HeaderItem && type != ControlType.Group) continue;
            nodes.Add(new CardNode { Name = (properties.Name ?? "").Trim(), Button = type == ControlType.Button, Enabled = properties.IsEnabled });
            elements.Add(element);
        }

        int index;
        var state = Card.Choose(nodes, out index);
        if (index == -1) return state;
        var button = elements[index];
        var groupId = groups[0].GetRuntimeId();
        var buttonId = button.GetRuntimeId();
        if (groupId == null || buttonId == null) return "manual";
        candidate = new Candidate {
            Window = foreground, Button = button, Id = string.Join(".", groupId) + "/" + string.Join(".", buttonId),
            Names = nodes.Select(node => node.Name).ToArray()
        };
        return state;
    }

    static bool BelongsToWorkbench(AutomationElement group, AutomationElement root)
    {
        var walker = TreeWalker.ControlViewWalker;
        var parent = group;
        var documents = 0;
        for (var depth = 0; depth < 48; depth++)
        {
            parent = walker.GetParent(parent);
            if (parent == null) return false;
            if (Automation.Compare(parent, root)) return true;
            if (parent.Current.ControlType == ControlType.Document && ++documents > 1) return false;
        }
        return false;
    }
}
