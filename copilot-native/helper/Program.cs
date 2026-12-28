using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Windows.Automation;
using Native = Interop.UIAutomationClient;

internal sealed class Program
{
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out int pid);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr hwnd);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd, int attribute, out int value, int size);

    const int DwmwaCloaked = 14;
    const int ElementNotAvailable = unchecked((int)0x80040201);
    const int NotSupported = unchecked((int)0x80040204);
    const Native.TreeScope Descendants = Native.TreeScope.TreeScope_Descendants;
    readonly Native.IUIAutomation2 automation;
    readonly Native.IUIAutomationTreeWalker rawWalker;
    readonly Native.IUIAutomationCondition anchor, cardRoots, allElements;
    IntPtr window;
    int windowPid;
    readonly HashSet<string> invoked = new HashSet<string>();

    sealed class Candidate
    {
        public Native.IUIAutomationElement Button;
        public string Id;
        public string[] Names;
    }

    Program(string label)
    {
        // All elements and the Invoke pattern come from this client. Setting
        // AutoSetFocus on a different client would not affect the action.
        automation = (Native.IUIAutomation2)new Native.CUIAutomation8();
        FocusPolicy.Configure(() => automation.AutoSetFocus = 0, () => automation.AutoSetFocus != 0);
        rawWalker = automation.RawViewWalker;
        anchor = automation.CreateAndCondition(Named(label),
            automation.CreatePropertyCondition(AutomationElement.ControlTypeProperty.Id, ControlType.Button.Id));
        var focusable = automation.CreatePropertyCondition(AutomationElement.IsKeyboardFocusableProperty.Id, true);
        cardRoots = Card.Carousels.Select(Named).Aggregate(focusable, automation.CreateOrCondition);
        allElements = automation.CreateTrueCondition();
    }

    Native.IUIAutomationCondition Named(string name) => automation.CreatePropertyCondition(AutomationElement.NameProperty.Id, name);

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
        while (window == IntPtr.Zero && Console.ReadLine() == "bind")
            Console.WriteLine(Bind());
        if (window == IntPtr.Zero) return;

        while (Console.ReadLine() == "scan")
        {
            bool foregroundScan = GetForegroundWindow() == window;
            Candidate first;
            string state = TryRead(out first);
            // An empty background tree can be transient while Chromium is covered.
            if (state == "card-none" && foregroundScan && GetForegroundWindow() == window) invoked.Clear();
            if (first == null || invoked.Contains(first.Id))
            {
                Console.WriteLine(first == null ? state : "duplicate");
                continue;
            }

            Console.WriteLine("candidate");
            if (Console.ReadLine() != "confirm") return;
            Console.WriteLine(Confirm(first));
        }
    }

    string Bind()
    {
        var foreground = GetForegroundWindow();
        if (foreground == IntPtr.Zero) return "background";
        int pid;
        if (GetWindowThreadProcessId(foreground, out pid) == 0) return "window-owner";
        try
        {
            using (var process = Process.GetProcessById(pid))
            {
                if (process.ProcessName != "Code" && process.ProcessName != "Code - Insiders") return "window-owner";
            }
        }
        catch (ArgumentException) { return "window-owner"; }

        if (!IsAvailable(foreground, pid)) return "window-unavailable";
        try
        {
            var state = ReadWorkbench(foreground, out _, out _);
            if (state != null) return state;
        }
        catch (COMException error) when (error.ErrorCode == ElementNotAvailable) { return "changed"; }
        if (GetForegroundWindow() != foreground || !IsAvailable(foreground, pid)) return "background";
        window = foreground;
        windowPid = pid;
        return "bound";
    }

    static bool IsAvailable(IntPtr hwnd, int owner)
    {
        int pid, cloaked;
        return GetWindowThreadProcessId(hwnd, out pid) != 0 && pid == owner &&
            IsWindowVisible(hwnd) && !IsIconic(hwnd) && IsWindowEnabled(hwnd) &&
            DwmGetWindowAttribute(hwnd, DwmwaCloaked, out cloaked, sizeof(int)) == 0 && cloaked == 0 &&
            GetForegroundWindow() != IntPtr.Zero;
    }

    string Confirm(Candidate first)
    {
        try
        {
            Candidate current;
            var state = TryRead(out current);
            if (current == null) return state;
            if (first.Id != current.Id ||
                !first.Names.SequenceEqual(current.Names)) return "changed";

            var button = current.Button;
            Native.IUIAutomationInvokePattern pattern;
            try { pattern = button.GetCurrentPattern(InvokePattern.Pattern.Id) as Native.IUIAutomationInvokePattern; }
            catch (COMException error) when (error.ErrorCode == NotSupported) { return "button-pattern"; }
            if (pattern == null) return "button-pattern";
            if (button.CurrentControlType != ControlType.Button.Id || button.CurrentIsEnabled == 0 ||
                button.CurrentIsOffscreen != 0 || !Card.IsOnce(button.CurrentName ?? "")) return "changed";

            // Mark the attempt before Invoke. Even a provider error can arrive after the UI acted.
            if (!IsAvailable(window, windowPid)) return "window-unavailable";
            FocusPolicy.RequireDisabled(() => automation.AutoSetFocus != 0);
            Console.WriteLine("attempting");
            invoked.Add(current.Id);
            pattern.Invoke();
            return "invoked";
        }
        catch (COMException error) when (error.ErrorCode == ElementNotAvailable && !invoked.Contains(first.Id))
        {
            return "changed";
        }
    }

    string TryRead(out Candidate candidate)
    {
        candidate = null;
        try { return Read(out candidate); }
        catch (COMException error) when (error.ErrorCode == ElementNotAvailable) { return "changed"; }
    }

    string ReadWorkbench(IntPtr hwnd, out Native.IUIAutomationElement root, out Native.IUIAutomationElement workbench)
    {
        workbench = null;
        root = automation.ElementFromHandle(hwnd);
        if (root == null || (GetForegroundWindow() == hwnd && root.CurrentIsOffscreen != 0)) return "window-tree";
        var marker = root.FindFirst(Descendants, anchor);
        if (marker == null || marker.CurrentIsOffscreen != 0) return "window-marker";
        workbench = WorkbenchDocument(marker, root);
        return workbench == null ? "window-tree" : null;
    }

    string Read(out Candidate candidate)
    {
        candidate = null;
        if (!IsAvailable(window, windowPid)) return "window-unavailable";
        if (GetForegroundWindow() != window)
        {
            // Ask the bound Chromium renderer for current accessibility data.
            // The read-only refresh never selects a card or changes focus.
            try { BackgroundProviderRefresh.Read(window, 64, 3000); }
            catch (ScanFailureException) { return "window-refresh"; }
            if (!IsAvailable(window, windowPid)) return "window-unavailable";
        }
        Native.IUIAutomationElement root, workbench;
        var windowState = ReadWorkbench(window, out root, out workbench);
        if (windowState != null) return windowState;

        Native.IUIAutomationElement carousel = null, dialog = null;
        string dialogName = null;
        var scopes = root.FindAll(Descendants, cardRoots);
        int scopeCount = scopes.Length;
        for (int i = 0; i < scopeCount; i++)
        {
            var element = scopes.GetElement(i);
            if (element.CurrentIsOffscreen != 0) continue;
            var type = element.CurrentControlType;
            if (type != ControlType.Group.Id && type != ControlType.Pane.Id && type != ControlType.Custom.Id) continue;
            var name = (element.CurrentName ?? "").Trim();
            bool isCarousel = Card.Carousels.Contains(name);
            if (!isCarousel && !Card.IsDialog(name)) continue;
            var document = WorkbenchDocument(element, root);
            if (document == null || automation.CompareElements(document, workbench) == 0) continue;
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
        if (carousel != null && dialog != null && !IsDescendant(dialog, carousel)) return "card-multiple";
        var cardRoot = dialog ?? carousel;
        var subtree = cardRoot.FindAll(Descendants, allElements);
        int count = subtree.Length;
        if (count > 600) return "card-size";

        var nodes = new List<CardNode>();
        var elements = new List<Native.IUIAutomationElement>();
        for (int i = 0; i < count; i++)
        {
            var element = subtree.GetElement(i);
            if (element.CurrentIsOffscreen != 0) continue;
            var type = element.CurrentControlType;
            if (type != ControlType.Text.Id && type != ControlType.Button.Id && type != ControlType.Header.Id &&
                type != ControlType.HeaderItem.Id && type != ControlType.Group.Id) continue;
            nodes.Add(new CardNode { Name = (element.CurrentName ?? "").Trim(), Button = type == ControlType.Button.Id,
                Enabled = element.CurrentIsEnabled != 0 });
            elements.Add(element);
        }

        int index;
        var state = Card.Choose(dialogName, dialog == null, nodes, out index);
        if (index == -1) return state;
        var button = elements[index];
        var buttonDocument = WorkbenchDocument(button, root);
        if (buttonDocument == null || automation.CompareElements(buttonDocument, workbench) == 0) return "card-scope";
        var groupId = cardRoot.GetRuntimeId();
        var buttonId = button.GetRuntimeId();
        if (groupId == null || buttonId == null) return "card-scope";
        candidate = new Candidate {
            Button = button, Id = string.Join(".", groupId) + "/" + string.Join(".", buttonId),
            Names = new[] { dialogName }.Concat(nodes.Select(node => node.Name)).ToArray()
        };
        return state;
    }

    Native.IUIAutomationElement WorkbenchDocument(Native.IUIAutomationElement element, Native.IUIAutomationElement root)
    {
        Native.IUIAutomationElement document = null;
        for (int depth = 0; depth < 64 && element != null; depth++, element = rawWalker.GetParentElement(element))
        {
            if (automation.CompareElements(element, root) != 0) return document ?? root;
            if (element.CurrentControlType != ControlType.Document.Id) continue;
            if (document != null) return null;
            document = element;
        }
        return null;
    }

    bool IsDescendant(Native.IUIAutomationElement element, Native.IUIAutomationElement container)
    {
        for (int depth = 0; depth < 64 && element != null; depth++)
        {
            element = rawWalker.GetParentElement(element);
            if (element != null && automation.CompareElements(element, container) != 0) return true;
        }
        return false;
    }
}
