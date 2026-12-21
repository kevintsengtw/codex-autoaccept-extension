using System;
using System.Diagnostics;
using System.IO;
using System.Threading.Tasks;

internal static class MockLauncher
{
    private static void Pump(Stream source, Stream destination)
    {
        var buffer = new byte[4096];
        int length;
        while ((length = source.Read(buffer, 0, buffer.Length)) > 0)
        {
            destination.Write(buffer, 0, length);
            destination.Flush();
        }
    }

    public static int Main()
    {
        var script = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "compatibility-mock.cjs");
        var start = new ProcessStartInfo
        {
            FileName = Environment.GetEnvironmentVariable("CAA_MOCK_NODE") ?? "node.exe",
            Arguments = "\"" + script + "\"",
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true
        };

        using (var child = Process.Start(start))
        {
            Task.Run(() =>
            {
                using (var pipe = child.StandardInput.BaseStream)
                    Pump(Console.OpenStandardInput(), pipe);
            });
            var output = Task.Run(() => Pump(child.StandardOutput.BaseStream, Console.OpenStandardOutput()));
            var errors = Task.Run(() => Pump(child.StandardError.BaseStream, Console.OpenStandardError()));
            child.WaitForExit();
            Task.WaitAll(output, errors);
            return child.ExitCode;
        }
    }
}
