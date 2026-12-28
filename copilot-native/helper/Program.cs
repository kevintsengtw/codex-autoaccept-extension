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
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out int pid);

    readonly Condition anchor;
    IntPtr window;
    readonly HashSet<string> invoked = new HashSet<string>();
    static readonly Condition CardRoots = new OrCondition(Card.Carousels.Select(name => Named(name))
        .Concat(new[] { new PropertyCondition(AutomationElement.IsKeyboardFocusableProperty, true) }).ToArray());
    static readonly Condition ButtonType = new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button);
    static Condition Named(string name) => new PropertyCondition(AutomationElement.NameProperty, name);

    sealed class Candidate
    {
        public IntPtr Window;
        public AutomationElement Button;
        public string Id;
        public string[] Names;
    }

    Program(string label)
    {
        anchor = new AndCondition(Named(label), ButtonType);
    }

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
            if (state == "card-none") invoked.Clear();
            if (first == null || invoked.Contains(first.Id))
            {
                Console.WriteLine(first == null ? state : "duplicate");
                continue;
            }

            Console.WriteLine("candidate");
            switch (Console.ReadLine())
            {
                case "confirm":
                    Console.WriteLine(Confirm(first));
                    break;
                case "cancel":
                    Console.WriteLine("background");
                    break;
                default:
                    return;
            }
        }
    }

    string Confirm(Candidate first)
    {
        try
        {
            Candidate current;
            var state = TryRead(out current);
            if (current == null) return state;
            if (first.Window != current.Window || first.Id != current.Id ||
                !first.Names.SequenceEqual(current.Names)) return "changed";

            object pattern;
            if (!current.Button.TryGetCurrentPattern(InvokePattern.Pattern, out pattern)) return "button-pattern";
            var properties = current.Button.Current;
            if (properties.ControlType != ControlType.Button || !properties.IsEnabled || properties.IsOffscreen ||
                !Card.IsOnce(properties.Name ?? "") || GetForegroundWindow() != current.Window) return "changed";

            // Mark the attempt before Invoke. Even a provider error can arrive after the UI acted.
            Console.WriteLine("attempting");
            if (GetForegroundWindow() != current.Window) return "changed";
            invoked.Add(current.Id);
            ((InvokePattern)pattern).Invoke();
            return "invoked";
        }
        catch (ElementNotAvailableException) when (!invoked.Contains(first.Id))
        {
            return "changed";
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
        int pid;
        if (GetWindowThreadProcessId(foreground, out pid) == 0) return "window-owner";
        using (var process = Process.GetProcessById(pid))
        {
            if (process.ProcessName != "Code" && process.ProcessName != "Code - Insiders") return "window-owner";
        }
        var root = AutomationElement.FromHandle(foreground);
        if (root == null || root.Current.IsOffscreen) return "window-tree";
        var marker = root.FindFirst(TreeScope.Descendants, anchor);
        if (marker == null || marker.Current.IsOffscreen) return "window-marker";
        var workbench = WorkbenchDocument(marker, root);
        if (workbench == null) return "window-tree";
        window = foreground;

        AutomationElement carousel = null, dialog = null;
        string dialogName = null;
        foreach (AutomationElement element in root.FindAll(TreeScope.Descendants, CardRoots))
        {
            var properties = element.Current;
            if (properties.IsOffscreen) continue;
            var type = properties.ControlType;
            if (type != ControlType.Group && type != ControlType.Pane && type != ControlType.Custom) continue;
            var name = (properties.Name ?? "").Trim();
            bool isCarousel = Card.Carousels.Contains(name);
            if (!isCarousel && !Card.IsDialog(name)) continue;
            var document = WorkbenchDocument(element, root);
            if (document == null || !Automation.Compare(document, workbench)) continue;
            if (isCarousel)
            {
                if (carousel != null) return "card-multiple";
                carousel = element;
            }
            else
            {
                if (dialog != null) return "card-multiple";
                dialog = element;
                dialogName = name;
            }
        }
        if (carousel == null && dialog == null) return "card-none";
        if (carousel != null && dialog != null)
        {
            if (!IsDescendant(dialog, carousel)) return "card-multiple";
            if (carousel.FindAll(TreeScope.Descendants, ButtonType).Cast<AutomationElement>()
                .Any(control => !control.Current.IsOffscreen && Card.SignalsMultipleCards(control.Current.Name ?? ""))) return "card-batch";
        }
        var cardRoot = dialog ?? carousel;
        var subtree = cardRoot.FindAll(TreeScope.Descendants, Condition.TrueCondition);
        if (subtree.Count > 600) return "card-size";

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
        var state = Card.Choose(dialogName, nodes, out index);
        if (index == -1) return state;
        var button = elements[index];
        var groupId = cardRoot.GetRuntimeId();
        var buttonId = button.GetRuntimeId();
        if (groupId == null || buttonId == null) return "card-scope";
        candidate = new Candidate {
            Window = foreground, Button = button, Id = string.Join(".", groupId) + "/" + string.Join(".", buttonId),
            Names = new[] { dialogName }.Concat(nodes.Select(node => node.Name)).ToArray()
        };
        return state;
    }

    static AutomationElement WorkbenchDocument(AutomationElement element, AutomationElement root)
    {
        AutomationElement document = null;
        for (int depth = 0; depth < 64 && element != null; depth++, element = TreeWalker.RawViewWalker.GetParent(element))
        {
            if (Automation.Compare(element, root)) return document ?? root;
            if (element.Current.ControlType != ControlType.Document) continue;
            if (document != null) return null;
            document = element;
        }
        return null;
    }

    static bool IsDescendant(AutomationElement element, AutomationElement container)
    {
        for (int depth = 0; depth < 64 && element != null; depth++)
        {
            element = TreeWalker.RawViewWalker.GetParent(element);
            if (element != null && Automation.Compare(element, container)) return true;
        }
        return false;
    }
}
