using System.IO;
using System.Text;
using Microsoft.Extensions.Options;

namespace TuvungSync.App;

/// <summary>
/// Bộ lập lịch chạy trong tiến trình WPF (kể cả khi cửa sổ đã thu xuống tray).
/// Thay đổi cấu hình từ UI sẽ huỷ vòng lặp cũ và tính lại mốc tiếp theo ngay.
/// </summary>
public sealed class AppSyncScheduler
{
    private readonly object _gate = new();
    private CancellationTokenSource? _cts;
    private SyncRunner? _runner;
    private SyncOptions _options = new();

    // Khoá ở tầng scheduler: đổi cấu hình tạo SyncRunner mới (gate riêng trong runner),
    // khoá này đảm bảo không bao giờ có hai lượt pg_restore song song vào cùng DB đích.
    private readonly SemaphoreSlim _runGate = new(1, 1);

    public DateTime? NextRunAt { get; private set; }

    public bool IsRunningNow { get; private set; }

    public string LastResult { get; private set; } = "Chưa chạy lượt nào trong phiên này.";

    public event Action? StatusChanged;

    private string BackupDirFullPath =>
        Path.IsPathRooted(_options.BackupDir)
            ? _options.BackupDir
            : Path.Combine(AppContext.BaseDirectory, _options.BackupDir);

    private string LastRunStatePath => Path.Combine(BackupDirFullPath, "last-sync.txt");

    private DateTime? _lastRun;
    private bool _lastRunLoaded;

    /// <summary>Mốc chạy thành công gần nhất (đọc một lần từ last-sync.txt, cập nhật sau mỗi lượt đạt).</summary>
    public DateTime? LastSuccessfulRun
    {
        get
        {
            if (!_lastRunLoaded)
            {
                _lastRun = ReadLastRun();
                _lastRunLoaded = true;
            }

            return _lastRun;
        }
    }

    public void Start(SyncOptions options) => UpdateOptions(options, checkMissedOnStart: true);

    public void UpdateOptions(SyncOptions options, bool checkMissedOnStart = false)
    {
        CancellationTokenSource cts;
        SyncRunner runner;
        SyncOptions snapshot;
        lock (_gate)
        {
            _options = options.Clone().NormalizeDefaults();
            snapshot = _options.Clone();
            // Chỉ Cancel, không Dispose ngay: vòng lặp cũ có thể vẫn giữ token của CTS này.
            _cts?.Cancel();
            _cts = new CancellationTokenSource();
            cts = _cts;
            _runner = CreateRunner(snapshot);
            runner = _runner;
            NextRunAt = null;
            // Đổi cấu hình có thể đổi BackupDir → đọc lại mốc chạy ở thư mục mới.
            _lastRun = null;
            _lastRunLoaded = false;
        }

        _ = RunLoopAsync(snapshot, runner, cts.Token, checkMissedOnStart);
        RaiseStatusChanged();
    }

    public async Task<bool> RunOnceNowAsync()
    {
        SyncRunner? runner;
        lock (_gate)
        {
            runner = _runner;
        }

        if (runner is null)
        {
            return false;
        }

        return await RunOnceAsync(runner, CancellationToken.None);
    }

    private SyncRunner CreateRunner(SyncOptions options)
    {
        var logger = new FileSyncLogger(() => _options);
        return new SyncRunner(Options.Create(options.Clone()), logger);
    }

    private async Task RunLoopAsync(
        SyncOptions options, SyncRunner runner, CancellationToken ct, bool checkMissedOnStart)
    {
        try
        {
            if (options.RunOnStart)
            {
                await RunOnceAsync(runner, ct);
            }
            else if (checkMissedOnStart && options.UseFixedSchedule && options.RunMissedOnWake)
            {
                // Máy tắt/ngủ đúng mốc giờ: app mở lại sau mốc đó thì chạy bù một lượt.
                // Chỉ kiểm tra lúc khởi động tiến trình, không làm mỗi lần lưu cấu hình.
                // Mốc chạy thành công gần nhất lưu trong last-sync.txt nên mỗi mốc chỉ bù một lần.
                var missed = options.GetLastScheduledRun(DateTime.Now);
                var lastRun = LastSuccessfulRun;
                if (missed is not null && (lastRun is null || lastRun.Value < missed.Value))
                {
                    AppendLocalLog(
                        $"Lỡ mốc đồng bộ {missed:dd/MM/yyyy HH:mm:ss} — chạy bù ngay khi khởi động.");
                    await RunOnceAsync(runner, ct);
                }
                else if (missed is not null)
                {
                    AppendLocalLog(
                        $"Mốc {missed:dd/MM/yyyy HH:mm:ss} đã được đồng bộ — không chạy bù lặp.");
                }
            }

            while (!ct.IsCancellationRequested)
            {
                TimeSpan delay;
                DateTime? scheduledTarget = null;
                if (options.UseFixedSchedule)
                {
                    var next = options.GetNextScheduledRun(DateTime.Now);
                    NextRunAt = next;
                    RaiseStatusChanged();
                    if (next is null)
                    {
                        AppendLocalLog("Lịch cố định không có mốc hợp lệ — kiểm tra ScheduleTimes/ScheduleDays.");
                        await Task.Delay(TimeSpan.FromMinutes(10), ct);
                        continue;
                    }

                    scheduledTarget = next;
                    delay = next.Value - DateTime.Now;
                }
                else
                {
                    var interval = TimeSpan.FromHours(Math.Max(0.05, options.IntervalHours));
                    NextRunAt = DateTime.Now.Add(interval);
                    delay = interval;
                    RaiseStatusChanged();
                }

                await DelayInChunksAsync(delay, ct);

                // Máy thức dậy sau mốc giờ: nếu người dùng tắt "chạy bù" thì bỏ lượt này
                // thay vì đồng bộ muộn. Ngưỡng 2 phút chừa cho sai lệch của chính delay.
                if (scheduledTarget is not null &&
                    !options.RunMissedOnWake &&
                    DateTime.Now > scheduledTarget.Value.AddMinutes(2))
                {
                    AppendLocalLog(
                        $"Đã qua mốc {scheduledTarget:dd/MM/yyyy HH:mm:ss} và 'chạy bù' đang tắt — " +
                        "bỏ lượt này, chờ mốc tiếp theo.");
                    continue;
                }

                await RunOnceAsync(runner, ct);
            }
        }
        catch (OperationCanceledException)
        {
            // Đổi cấu hình hoặc thoát app: vòng lặp cũ dừng lặng lẽ.
        }
        catch (Exception ex)
        {
            AppendLocalLog($"Lỗi vòng lặp lịch: {ex.Message}");
            try
            {
                await Task.Delay(TimeSpan.FromMinutes(1), ct);
            }
            catch
            {
                // Token đã huỷ khi đổi cấu hình/thoát app.
            }
        }
    }

    private async Task<bool> RunOnceAsync(SyncRunner runner, CancellationToken ct)
    {
        await _runGate.WaitAsync(ct);
        IsRunningNow = true;
        RaiseStatusChanged();
        try
        {
            var ok = await runner.RunOnceAsync(ct);
            LastResult = ok ? "Lượt gần nhất: thành công." : "Lượt gần nhất: thất bại (xem log).";
            if (ok)
            {
                WriteLastRun(DateTime.Now);
            }

            return ok;
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            LastResult = "Đã huỷ lượt đồng bộ do đổi cấu hình hoặc tắt app.";
            throw;
        }
        catch (Exception ex)
        {
            LastResult = $"Lượt gần nhất lỗi: {ex.Message}";
            AppendLocalLog(LastResult);
            return false;
        }
        finally
        {
            IsRunningNow = false;
            RaiseStatusChanged();
            _runGate.Release();
        }
    }

    private static async Task DelayInChunksAsync(TimeSpan delay, CancellationToken ct)
    {
        var until = DateTime.Now.Add(delay);
        while (!ct.IsCancellationRequested)
        {
            var remaining = until - DateTime.Now;
            if (remaining <= TimeSpan.Zero)
            {
                return;
            }

            var chunk = remaining > TimeSpan.FromHours(12) ? TimeSpan.FromHours(12) : remaining;
            await Task.Delay(chunk, ct);
        }
    }

    private void AppendLocalLog(string message)
    {
        try
        {
            Directory.CreateDirectory(BackupDirFullPath);
            var line = $"[{DateTime.Now:yyyy-MM-dd HH:mm:ss}] [Scheduler] {message}{Environment.NewLine}";
            File.AppendAllText(Path.Combine(BackupDirFullPath, "service-sync.log"), line, Encoding.UTF8);
        }
        catch
        {
            // Bỏ qua lỗi ghi log phụ.
        }
    }

    private DateTime? ReadLastRun()
    {
        try
        {
            if (!File.Exists(LastRunStatePath))
            {
                return null;
            }

            var text = File.ReadAllText(LastRunStatePath).Trim();
            return DateTime.TryParse(
                text,
                System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.None,
                out var parsed)
                ? parsed
                : null;
        }
        catch
        {
            return null;
        }
    }

    private void WriteLastRun(DateTime when)
    {
        _lastRun = when;
        _lastRunLoaded = true;
        try
        {
            Directory.CreateDirectory(BackupDirFullPath);
            File.WriteAllText(
                LastRunStatePath,
                when.ToString("o", System.Globalization.CultureInfo.InvariantCulture));
        }
        catch
        {
            // Không ghi được mốc chỉ khiến lần khởi động sau có thể chạy bù thêm — không chặn đồng bộ.
        }
    }

    private void RaiseStatusChanged()
    {
        try
        {
            StatusChanged?.Invoke();
        }
        catch
        {
            // UI có thể đang tắt.
        }
    }
}
