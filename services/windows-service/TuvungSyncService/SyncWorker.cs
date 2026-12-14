using Microsoft.Extensions.Options;

namespace TuvungSyncService;

/// <summary>
/// Vòng lặp lịch: chạy đồng bộ ngay khi khởi động (tuỳ cấu hình), sau đó lặp mỗi
/// <see cref="SyncOptions.IntervalHours"/> giờ. Một lượt chạy xong mới chờ tick kế tiếp
/// nên không bao giờ chồng lượt lên nhau.
/// </summary>
public sealed class SyncWorker(
    SyncRunner runner,
    IOptions<SyncOptions> options,
    ILogger<SyncWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var opts = options.Value;
        logger.LogInformation(
            "Tuvung Supabase Sync khởi động. Chu kỳ {IntervalHours} giờ, RunOnStart={RunOnStart}.",
            opts.IntervalHours, opts.RunOnStart);

        if (opts.RunOnStart)
        {
            await RunOnceAsync(stoppingToken);
        }

        var interval = TimeSpan.FromHours(Math.Max(0.05, opts.IntervalHours));
        using var timer = new PeriodicTimer(interval);
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                if (!await timer.WaitForNextTickAsync(stoppingToken))
                {
                    break;
                }
            }
            catch (OperationCanceledException)
            {
                break;
            }

            await RunOnceAsync(stoppingToken);
        }
    }

    private async Task RunOnceAsync(CancellationToken stoppingToken)
    {
        try
        {
            var ok = await runner.RunOnceAsync(stoppingToken);
            logger.LogInformation("Lượt đồng bộ kết thúc: {Result}.", ok ? "thành công" : "thất bại (xem log)");
        }
        catch (OperationCanceledException)
        {
            logger.LogInformation("Đang tắt service, huỷ lượt đồng bộ đang chạy.");
        }
        catch (Exception ex)
        {
            // Không được để exception làm chết BackgroundService: chỉ log và chờ lượt sau.
            logger.LogError(ex, "Lượt đồng bộ nổ exception không mong đợi.");
        }
    }
}
