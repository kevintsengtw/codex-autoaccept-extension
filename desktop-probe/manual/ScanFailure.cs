using System;

internal enum ScanFailureReason { NODE_LIMIT, DEPTH_LIMIT, TREE_REPEAT, READ }
internal enum ScanOrigin { UIA, MSAA }
internal enum ScanStage { Scan, Revalidation }

internal sealed class ScanFailureException : InvalidOperationException
{
    public readonly ScanFailureReason Reason;
    public readonly ScanOrigin Origin;
    public ScanFailureException(ScanFailureReason reason, ScanOrigin origin) : base(reason.ToString())
    { Reason = reason; Origin = origin; }

    public static ScanFailureException From(Exception error)
    {
        while (error is AggregateException)
        {
            var errors = ((AggregateException)error).Flatten().InnerExceptions;
            if (errors.Count != 1) return null;
            error = errors[0];
        }
        return error as ScanFailureException;
    }
}
