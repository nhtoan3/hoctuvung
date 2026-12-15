using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Text;
using System.Windows;
using System.Windows.Threading;
using Microsoft.Win32;
using MessageBox = System.Windows.MessageBox;
using WpfApplication = System.Windows.Application;

namespace TuvungSync.App;

public partial class MainWindow : Window
{
    private const string RunKeyPath = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private const string RunValueName = "TuvungSyncApp";

    private readonly SyncConfigStore _store = new();
    private readonly AppSyncScheduler _scheduler = new();
    private readonly DispatcherTimer _uiTimer = new() { Interval = TimeSpan.FromSeconds(2) };

    private SyncOptions _options = new();
    private System.Windows.Forms.NotifyIcon? _trayIcon;
    private bool _exitRequested;
    private bool _updatingAutostart;
    private bool _runningManual;

    public MainWindow(string[] args)
    {
        _ = args; // --background đã được App xử lý bằng cách không Show() cửa sổ này.
        InitializeComponent();
        Closing += MainWindow_Closing;
        StateChanged += MainWindow_StateChanged;

        var loaded = _store.Load();
        _options = loaded.Options;
        ConfigPathText.Text = loaded.Path;

        BindControls(_options);
        SetupTray();

        _scheduler.StatusChanged += OnSchedulerStatusChanged;
        _scheduler.Start(_options);

        _uiTimer.Tick += (_, _) =>
        {
            UpdateStatus();
            RefreshLog();
        };
        _uiTimer.Start();

        UpdateAutostartCheckbox();
        UpdateStatus();
        RefreshLog();
    }

    private void BindControls(SyncOptions options)
    {
        SupabasePassword.Password = options.SupabaseDbUrl ?? "";
        LocalDbText.Text = options.LocalDbUrl ?? "";
        PgBinText.Text = options.PgBin ?? "";
        BackupDirText.Text = options.BackupDir ?? "";
        KeepText.Text = options.Keep.ToString(CultureInfo.InvariantCulture);

        IntervalHoursText.Text = options.IntervalHours.ToString(CultureInfo.InvariantCulture);
        IntervalRadio.IsChecked = !options.UseFixedSchedule;
        FixedRadio.IsChecked = options.UseFixedSchedule;
        ScheduleTimesText.Text = string.Join(", ", options.ScheduleTimes ?? new List<string>());

        var days = options.ParsedScheduleDays().ToHashSet();
        DayMon.IsChecked = days.Contains(DayOfWeek.Monday);
        DayTue.IsChecked = days.Contains(DayOfWeek.Tuesday);
        DayWed.IsChecked = days.Contains(DayOfWeek.Wednesday);
        DayThu.IsChecked = days.Contains(DayOfWeek.Thursday);
        DayFri.IsChecked = days.Contains(DayOfWeek.Friday);
        DaySat.IsChecked = days.Contains(DayOfWeek.Saturday);
        DaySun.IsChecked = days.Contains(DayOfWeek.Sunday);

        RunOnStartCheck.IsChecked = options.RunOnStart;
        RunMissedCheck.IsChecked = options.RunMissedOnWake;
    }

    private SyncOptions? CollectOptions()
    {
        if (!TryParseDouble(IntervalHoursText.Text, out var intervalHours))
        {
            MessageBox.Show("IntervalHours phải là số giờ hợp lệ.", "Tuvung Sync", MessageBoxButton.OK, MessageBoxImage.Warning);
            return null;
        }

        if (!int.TryParse(KeepText.Text, NumberStyles.Integer, CultureInfo.InvariantCulture, out var keep) || keep <= 0)
        {
            MessageBox.Show("Số bản dump giữ lại phải là số nguyên dương.", "Tuvung Sync", MessageBoxButton.OK, MessageBoxImage.Warning);
            return null;
        }

        var times = ScheduleTimesText.Text
            .Split(new[] { ',', ';' }, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .ToList();
        var useFixed = FixedRadio.IsChecked == true;
        if (useFixed && SyncOptions.ParseScheduleTimes(times).Count == 0)
        {
            MessageBox.Show("Hãy nhập ít nhất một giờ hợp lệ theo dạng HH:mm, ví dụ 02:00.", "Tuvung Sync", MessageBoxButton.OK, MessageBoxImage.Warning);
            return null;
        }

        var days = new List<string>();
        if (DayMon.IsChecked == true) days.Add("Mon");
        if (DayTue.IsChecked == true) days.Add("Tue");
        if (DayWed.IsChecked == true) days.Add("Wed");
        if (DayThu.IsChecked == true) days.Add("Thu");
        if (DayFri.IsChecked == true) days.Add("Fri");
        if (DaySat.IsChecked == true) days.Add("Sat");
        if (DaySun.IsChecked == true) days.Add("Sun");
        if (useFixed && days.Count == 0)
        {
            MessageBox.Show("Hãy chọn ít nhất một ngày áp dụng lịch cố định.", "Tuvung Sync", MessageBoxButton.OK, MessageBoxImage.Warning);
            return null;
        }

        return new SyncOptions
        {
            IntervalHours = intervalHours,
            RunOnStart = RunOnStartCheck.IsChecked == true,
            SupabaseDbUrl = SupabasePassword.Password.Trim(),
            LocalDbUrl = LocalDbText.Text.Trim(),
            PgBin = PgBinText.Text.Trim(),
            BackupDir = BackupDirText.Text.Trim(),
            Keep = keep,
            UseFixedSchedule = useFixed,
            ScheduleTimes = times,
            ScheduleDays = days,
            RunMissedOnWake = RunMissedCheck.IsChecked == true,
        }.NormalizeDefaults();
    }

    private void SaveButton_Click(object sender, RoutedEventArgs e)
    {
        var options = CollectOptions();
        if (options is null)
        {
            return;
        }

        try
        {
            _store.Save(options);
            _options = options;
            _scheduler.UpdateOptions(options);
            UpdateStatus();
            RefreshLog();
            MessageBox.Show(
                $"Đã lưu cấu hình vào {_store.ConfigPath}. App sẽ tính lại lịch ngay, không cần đăng xuất/đăng nhập lại.",
                "Tuvung Sync",
                MessageBoxButton.OK,
                MessageBoxImage.Information);
        }
        catch (Exception ex)
        {
            MessageBox.Show($"Không lưu được cấu hình: {ex.Message}", "Tuvung Sync", MessageBoxButton.OK, MessageBoxImage.Error);
        }
    }

    private async void RunNowButton_Click(object sender, RoutedEventArgs e)
    {
        await RunNowAsync();
    }

    private async Task RunNowAsync()
    {
        if (_runningManual)
        {
            return;
        }

        _runningManual = true;
        RunNowButton.IsEnabled = false;
        try
        {
            await _scheduler.RunOnceNowAsync();
        }
        finally
        {
            _runningManual = false;
            RunNowButton.IsEnabled = true;
            UpdateStatus();
            RefreshLog();
        }
    }

    private void OpenBackupsButton_Click(object sender, RoutedEventArgs e)
    {
        try
        {
            var dir = ResolveBackupDir(_options);
            Directory.CreateDirectory(dir);
            Process.Start(new ProcessStartInfo(dir) { UseShellExecute = true });
        }
        catch (Exception ex)
        {
            MessageBox.Show($"Không mở được thư mục backup: {ex.Message}", "Tuvung Sync", MessageBoxButton.OK, MessageBoxImage.Error);
        }
    }

    private void HideButton_Click(object sender, RoutedEventArgs e)
    {
        Hide();
    }

    private void AutostartCheck_Changed(object sender, RoutedEventArgs e)
    {
        if (_updatingAutostart)
        {
            return;
        }

        try
        {
            if (AutostartCheck.IsChecked == true)
            {
                RegisterAutostart();
            }
            else
            {
                UnregisterAutostart();
            }
        }
        catch (Exception ex)
        {
            MessageBox.Show($"Không đặt được tự khởi động cùng Windows: {ex.Message}", "Tuvung Sync", MessageBoxButton.OK, MessageBoxImage.Error);
            UpdateAutostartCheckbox();
        }
    }

    private void SetupTray()
    {
        var menu = new System.Windows.Forms.ContextMenuStrip();
        menu.Items.Add("Mở cấu hình", null, (_, _) => ShowFromTray());
        menu.Items.Add("Đồng bộ ngay", null, async (_, _) => await RunNowAsync());
        menu.Items.Add("Thoát hẳn", null, (_, _) => ExitApp());

        _trayIcon = new System.Windows.Forms.NotifyIcon
        {
            Icon = System.Drawing.SystemIcons.Information,
            Text = "Tuvung Sync — đang chạy nền",
            ContextMenuStrip = menu,
            Visible = true,
        };
        _trayIcon.DoubleClick += (_, _) => ShowFromTray();
    }

    private void ShowFromTray()
    {
        if (!Dispatcher.CheckAccess())
        {
            Dispatcher.BeginInvoke(new Action(ShowFromTray));
            return;
        }

        Show();
        WindowState = WindowState.Normal;
        Activate();
        Topmost = true;
        Topmost = false;
        Focus();
    }

    private void ExitApp()
    {
        _exitRequested = true;
        _trayIcon?.Dispose();
        _trayIcon = null;
        WpfApplication.Current.Shutdown();
    }

    private void MainWindow_StateChanged(object? sender, EventArgs e)
    {
        if (WindowState == WindowState.Minimized && !_exitRequested)
        {
            Hide();
        }
    }

    private void OnSchedulerStatusChanged()
    {
        if (!Dispatcher.CheckAccess())
        {
            Dispatcher.BeginInvoke(new Action(() =>
            {
                UpdateStatus();
                RefreshLog();
            }));
            return;
        }

        UpdateStatus();
        RefreshLog();
    }

    private void UpdateStatus()
    {
        NextRunText.Text = _scheduler.IsRunningNow
            ? "Trạng thái: đang đồng bộ..."
            : _scheduler.NextRunAt is null
                ? "Trạng thái: chưa tính được mốc đồng bộ tiếp theo."
                : $"Lượt tiếp theo: {_scheduler.NextRunAt:dd/MM/yyyy HH:mm:ss}";
        var lastRun = _scheduler.LastSuccessfulRun;
        LastResultText.Text = (lastRun is null
            ? "Chưa có lượt đồng bộ thành công nào được ghi nhận."
            : $"Lượt thành công gần nhất: {lastRun:dd/MM/yyyy HH:mm:ss}") +
            Environment.NewLine + _scheduler.LastResult;
    }

    private void RefreshLog()
    {
        try
        {
            var logPath = Path.Combine(ResolveBackupDir(_options), "service-sync.log");
            if (!File.Exists(logPath))
            {
                LogText.Text = "(Chưa có log)";
                return;
            }

            var text = ReadTail(logPath, 12000);
            if (LogText.Text != text)
            {
                LogText.Text = text;
            }

            LogText.ScrollToEnd();
        }
        catch
        {
            // Log đang được tiến trình đồng bộ ghi — thử lại ở tick sau.
        }
    }

    private static string ReadTail(string path, int maxChars)
    {
        using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
        if (stream.Length == 0)
        {
            return "";
        }

        var take = (int)Math.Min(stream.Length, maxChars);
        stream.Seek(-take, SeekOrigin.End);
        using var reader = new StreamReader(stream, Encoding.UTF8);
        return reader.ReadToEnd();
    }

    private static string ResolveBackupDir(SyncOptions options)
    {
        return Path.IsPathRooted(options.BackupDir)
            ? options.BackupDir
            : Path.Combine(AppContext.BaseDirectory, options.BackupDir);
    }

    private static bool TryParseDouble(string? text, out double value)
    {
        return double.TryParse(text, NumberStyles.Float, CultureInfo.CurrentCulture, out value) ||
               double.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out value);
    }

    private void UpdateAutostartCheckbox()
    {
        _updatingAutostart = true;
        try
        {
            AutostartCheck.IsChecked = IsAutostartRegistered();
        }
        finally
        {
            _updatingAutostart = false;
        }
    }

    private static bool IsAutostartRegistered()
    {
        using var key = Registry.CurrentUser.OpenSubKey(RunKeyPath);
        return key?.GetValue(RunValueName) is not null;
    }

    private static void RegisterAutostart()
    {
        var exePath = Environment.ProcessPath ?? Path.Combine(AppContext.BaseDirectory, "TuvungSync.App.exe");
        using var key = Registry.CurrentUser.CreateSubKey(RunKeyPath);
        key.SetValue(RunValueName, $"\"{exePath}\" --background", RegistryValueKind.String);
    }

    private static void UnregisterAutostart()
    {
        using var key = Registry.CurrentUser.OpenSubKey(RunKeyPath, writable: true);
        key?.DeleteValue(RunValueName, throwOnMissingValue: false);
    }

    private void MainWindow_Closing(object? sender, System.ComponentModel.CancelEventArgs e)
    {
        if (!_exitRequested)
        {
            e.Cancel = true;
            Hide();
        }
    }
}
