using System;

internal sealed class NodeBudgetChange
{
    public readonly int PreviousLimit, NextLimit;
    public readonly ScanOrigin Origin;
    public bool Expanded { get { return NextLimit > PreviousLimit; } }
    public NodeBudgetChange(int previousLimit, int nextLimit, ScanOrigin origin)
    { PreviousLimit = previousLimit; NextLimit = nextLimit; Origin = origin; }
}

// One auto-loop owns this budget. Recovery only schedules a fresh iteration;
// it never resets the gate, selects a candidate, or retries an approval.
internal sealed class NodeScanBudget
{
    readonly bool canGrow;
    public int Nodes { get; private set; }
    public NodeScanBudget(int nodes, bool automatic, bool readOnly, bool explicitlySet)
    {
        if (nodes < 1 || nodes > 10000) throw new ArgumentOutOfRangeException(nameof(nodes));
        Nodes = nodes;
        canGrow = automatic && !readOnly && !explicitlySet;
    }
    public bool TryRecover(Exception error, bool committed, AutoGate gate, long? epoch, Action<NodeBudgetChange> record)
    {
        var failure = ScanFailureException.From(error);
        if (!canGrow || committed || failure == null || failure.Reason != ScanFailureReason.NODE_LIMIT
            || (failure.Origin != ScanOrigin.UIA && failure.Origin != ScanOrigin.MSAA)
            || !epoch.HasValue || gate.GetEpoch() != epoch) return false;
        int next = Math.Min(10000, Nodes * 2);
        record(new NodeBudgetChange(Nodes, next, failure.Origin)); // A failed log must not silently apply recovery.
        Nodes = next;
        return true;
    }
}
