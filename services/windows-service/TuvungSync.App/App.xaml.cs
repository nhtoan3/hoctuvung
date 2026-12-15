using System.Threading;
using System.Windows;
using MessageBox = System.Windows.MessageBox;

namespace TuvungSync.App;

public partial class App : System.Windows.Application
{
    private Mutex? _mutex;

    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);

        _mutex = new Mutex(true, @"Local\TuvungSyncApp", out var createdNew);
        if (!createdNew)
        {
            MessageBox.Show(
                "Tuvung Sync App đang chạy nền rồi. Hãy mở biểu tượng dưới khay hệ thống.",
                "Tuvung Sync",
                MessageBoxButton.OK,
                MessageBoxImage.Information);
            Shutdown();
            return;
        }

        var window = new MainWindow(e.Args);
        MainWindow = window;

        var startInBackground = e.Args.Any(a =>
            string.Equals(a, "--background", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(a, "--minimized", StringComparison.OrdinalIgnoreCase));
        if (!startInBackground)
        {
            window.Show();
        }
    }

    protected override void OnExit(ExitEventArgs e)
    {
        try
        {
            _mutex?.ReleaseMutex();
        }
        catch
        {
            // Mutex có thể đã bị giải phóng bởi tiến trình khác khi tắt máy.
        }

        _mutex?.Dispose();
        base.OnExit(e);
    }
}
