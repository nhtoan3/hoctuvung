using System.IO;
using System.Text;
using Microsoft.Extensions.Logging;

namespace TuvungSync.App;

/// <summary>ILogger tối giản cho WPF app: ghi log đồng bộ vào cùng backups\service-sync.log.</summary>
public sealed class FileSyncLogger(Func<SyncOptions> optionsProvider) : ILogger<SyncRunner>
{
    private readonly object _lock = new();

    public IDisposable? BeginScope<TState>(TState state)
        where TState : notnull => null;

    public bool IsEnabled(LogLevel logLevel) => true;

    public void Log<TState>(
        LogLevel logLevel,
        EventId eventId,
        TState state,
        Exception? exception,
        Func<TState, Exception?, string> formatter)
    {
        if (formatter is null)
        {
            return;
        }

        var message = formatter(state, exception);
        if (string.IsNullOrWhiteSpace(message))
        {
            return;
        }

        WriteLine(logLevel, message, exception);
    }

    private void WriteLine(LogLevel logLevel, string message, Exception? exception)
    {
        try
        {
            var options = optionsProvider();
            var backupDir = Path.IsPathRooted(options.BackupDir)
                ? options.BackupDir
                : Path.Combine(AppContext.BaseDirectory, options.BackupDir);
            Directory.CreateDirectory(backupDir);

            var line = $"[{DateTime.Now:yyyy-MM-dd HH:mm:ss}] [{logLevel}] {message}" +
                       (exception is null ? string.Empty : Environment.NewLine + exception) +
                       Environment.NewLine;
            lock (_lock)
            {
                File.AppendAllText(Path.Combine(backupDir, "service-sync.log"), line, Encoding.UTF8);
            }
        }
        catch
        {
            // Log là tiện ích phụ; không để lỗi ghi log làm chết lượt đồng bộ.
        }
    }
}
