using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Options;

namespace TuvungSync.App;

/// <summary>
/// Một lượt đồng bộ: pg_dump Supabase -> verify (pg_restore --list + .sha256) ->
/// tạo DB/role nếu thiếu -> pg_restore --clean vào Postgres local.
/// Các bước theo đúng quy trình backup/restore của repo.
/// </summary>
public sealed class SyncRunner(
    IOptions<SyncOptions> options,
    ILogger<SyncRunner> logger)
{
    private readonly SemaphoreSlim _gate = new(1, 1);
    private readonly SyncOptions _opts = options.Value;

    private string BackupDirFullPath =>
        Path.IsPathRooted(_opts.BackupDir)
            ? _opts.BackupDir
            : Path.Combine(AppContext.BaseDirectory, _opts.BackupDir);

    public async Task<bool> RunOnceAsync(CancellationToken stoppingToken)
    {
        if (!await _gate.WaitAsync(0, stoppingToken))
        {
            logger.LogInformation("Đang có lượt đồng bộ chạy — bỏ qua lượt này.");
            return false;
        }

        try
        {
            return await RunOnceLockedAsync(stoppingToken);
        }
        finally
        {
            _gate.Release();
        }
    }

    private async Task<bool> RunOnceLockedAsync(CancellationToken cancellationToken)
    {
        Directory.CreateDirectory(BackupDirFullPath);

        var pgBin = FindPgBin();
        if (pgBin is null)
        {
            Fail("Không tìm thấy pg_dump.exe trong C:\\Program Files\\PostgreSQL\\*\\bin và PATH. " +
                 "Cài PostgreSQL for Windows hoặc đặt biến môi trường PG_BIN.");
            return false;
        }
        var pgDump = Path.Combine(pgBin, "pg_dump.exe");
        var pgRestore = Path.Combine(pgBin, "pg_restore.exe");
        var psql = Path.Combine(pgBin, "psql.exe");
        Info($"Dùng công cụ Postgres tại: {pgBin}");

        var supabaseUrl = Environment.GetEnvironmentVariable("SUPABASE_DB_URL")
                          ?? _opts.SupabaseDbUrl;
        if (string.IsNullOrWhiteSpace(supabaseUrl))
        {
            Fail("Thiếu SUPABASE_DB_URL (appsettings.json hoặc biến môi trường). " +
                 "Lấy connection string Session pooler cổng 5432 ở Supabase Dashboard -> Settings -> Database.");
            return false;
        }
        if (!supabaseUrl.StartsWith("postgresql://", StringComparison.OrdinalIgnoreCase) &&
            !supabaseUrl.StartsWith("postgres://", StringComparison.OrdinalIgnoreCase))
        {
            Fail("SUPABASE_DB_URL phải bắt đầu bằng postgresql:// — xem lại connection string.");
            return false;
        }
        if (Regex.IsMatch(supabaseUrl, @"@[^/]*:6543/"))
        {
            Info("CẢNH BÁO: URL dùng cổng 6543 (Transaction pooler) — pg_dump thường lỗi. Nên đổi sang Session pooler 5432.");
        }

        var localUrl = Environment.GetEnvironmentVariable("LOCAL_DB_URL") ?? _opts.LocalDbUrl;

        // ---- Backup (thử tối đa 2 lần, cách nhau 20 giây: mạng vừa wake dễ lỗi thoáng qua) ----
        var stamp = DateTime.Now.ToString("yyyyMMdd-HHmmss");
        var outName = $"tuvung-public-{stamp}.dump";
        var outPath = Path.Combine(BackupDirFullPath, outName);
        Info($"Đang dump schema public + extensions từ Supabase -> {outPath}");

        var dumped = false;
        for (var attempt = 1; attempt <= 2 && !dumped; attempt++)
        {
            if (attempt > 1)
            {
                Info("pg_dump lỗi lượt trước — thử lại sau 20 giây...");
                await Task.Delay(TimeSpan.FromSeconds(20), cancellationToken);
            }

            var (code, output) = await RunProcessAsync(
                pgDump,
                [supabaseUrl, "-Fc", "--no-owner", "--no-privileges",
                 "--schema=public", "--schema=extensions", "-f", outPath],
                cancellationToken);
            LogProcessOutput("pg_dump", output);
            dumped = code == 0 && File.Exists(outPath) && new FileInfo(outPath).Length > 0;
        }

        if (!dumped)
        {
            if (File.Exists(outPath)) File.Delete(outPath);
            Fail("pg_dump thất bại — đã xoá file dump dở. Kiểm tra SUPABASE_DB_URL (mật khẩu/host/cổng 5432).");
            return false;
        }

        // ---- Verify bằng pg_restore --list ----
        var (listCode, listing) = await RunProcessAsync(pgRestore, ["--list", outPath], cancellationToken);
        if (listCode != 0)
        {
            Fail("pg_restore --list thất bại — dump hỏng, dừng restore.");
            return false;
        }
        var tableCount = listing.Split('\n').Count(l => l.Contains("TABLE "));
        Info($"Dump hợp lệ: {tableCount} mục TABLE.");
        if (tableCount == 0)
        {
            Fail("Dump không có TABLE nào — dừng.");
            return false;
        }

        // ---- Checksum .sha256 (định dạng "<hash>  <ten file>" như sha256sum) ----
        await using (var stream = File.OpenRead(outPath))
        {
            var hashBytes = await SHA256.HashDataAsync(stream, cancellationToken);
            var hash = Convert.ToHexString(hashBytes).ToLowerInvariant();
            await File.WriteAllTextAsync(
                outPath + ".sha256", $"{hash}  {outName}{Environment.NewLine}", cancellationToken);
        }
        Info("Backup xong (kèm .sha256). File chứa password_hash — không commit/chia sẻ.");

        // ---- Giữ N bản gần nhất (chỉ xoá sau khi lượt mới đã verify đạt) ----
        PruneOldBackups();

        // ---- Tạo DB đích + role Supabase nếu thiếu (trước khi --clean) ----
        var dbName = ParseDbName(localUrl);
        if (dbName is null || !Regex.IsMatch(dbName, "^[A-Za-z0-9_]+$"))
        {
            Fail($"Không phân tích được tên DB từ LOCAL_DB_URL (db='{dbName}').");
            return false;
        }
        if (!await EnsureDatabaseAsync(psql, localUrl, dbName, cancellationToken))
        {
            return false;
        }
        await EnsureRolesAsync(psql, localUrl, cancellationToken);

        // ---- Restore (DESTRUCTIVE với DB local đích) ----
        Info($"Đang restore vào DB local '{dbName}' (mirror đọc — ghi trực tiếp vào đây sẽ bị thay thế)...");
        var (restoreCode, restoreOutput) = await RunProcessAsync(
            pgRestore,
            ["--clean", "--if-exists", "--no-owner", "--no-privileges", "-d", localUrl, outPath],
            cancellationToken);
        LogProcessOutput("pg_restore", restoreOutput);
        if (restoreCode != 0)
        {
            Fail($"pg_restore lỗi (mã {restoreCode}) — kiểm tra Postgres local đang chạy, LOCAL_DB_URL đúng, " +
                 "và đóng các kết nối pgAdmin đang giữ DB đích.");
            return false;
        }

        Info($"Đồng bộ xong: Supabase -> {dbName}.");
        return true;
    }

    private string? FindPgBin()
    {
        var configured = Environment.GetEnvironmentVariable("PG_BIN") ?? _opts.PgBin;
        if (!string.IsNullOrWhiteSpace(configured) && File.Exists(Path.Combine(configured, "pg_dump.exe")))
        {
            return configured;
        }

        var root = @"C:\Program Files\PostgreSQL";
        if (Directory.Exists(root))
        {
            var candidates = Directory.GetDirectories(root)
                .Select(d => Path.Combine(d, "bin"))
                .Where(b => File.Exists(Path.Combine(b, "pg_dump.exe")))
                .OrderByDescending(b => b, StringComparer.OrdinalIgnoreCase)
                .ToList();
            if (candidates.Count > 0)
            {
                return candidates[0];
            }
        }

        var pathVar = Environment.GetEnvironmentVariable("PATH") ?? "";
        foreach (var dir in pathVar.Split(';', StringSplitOptions.RemoveEmptyEntries))
        {
            if (File.Exists(Path.Combine(dir.Trim(), "pg_dump.exe")))
            {
                return dir.Trim();
            }
        }

        return null;
    }

    private static string? ParseDbName(string url)
    {
        var idx = url.LastIndexOf('/');
        if (idx < 0 || idx == url.Length - 1) return null;
        var tail = url[(idx + 1)..];
        var q = tail.IndexOf('?');
        return q >= 0 ? tail[..q] : tail;
    }

    private static string ServerUrl(string localUrl)
    {
        var idx = localUrl.LastIndexOf('/');
        if (idx < 0) return localUrl;
        var tail = localUrl[idx..]; // /dbname?query
        var q = tail.IndexOf('?');
        var query = q >= 0 ? tail[q..] : "";
        return localUrl[..idx] + "/postgres" + query;
    }

    private async Task<bool> EnsureDatabaseAsync(
        string psql, string localUrl, string dbName, CancellationToken ct)
    {
        var serverUrl = ServerUrl(localUrl);
        var (code, output) = await RunProcessAsync(
            psql,
            [serverUrl, "-t", "-A", "-c", $"SELECT 1 FROM pg_database WHERE datname='{dbName}'"],
            ct);
        if (code == 0 && output.Trim() == "1")
        {
            return true;
        }

        Info($"Tạo DB local: {dbName}");
        var (createCode, createOutput) = await RunProcessAsync(
            psql,
            [serverUrl, "-v", "ON_ERROR_STOP=1", "-q", "-c", $"CREATE DATABASE {dbName}"],
            ct);
        LogProcessOutput("psql", createOutput);
        if (createCode != 0)
        {
            Fail("Không tạo được DB đích — kiểm tra Postgres local và LOCAL_DB_URL.");
            return false;
        }
        return true;
    }

    private async Task EnsureRolesAsync(string psql, string localUrl, CancellationToken ct)
    {
        const string sql = """
            DO $$ BEGIN
              IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
              IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
              IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
              IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='supabase_admin') THEN CREATE ROLE supabase_admin NOLOGIN; END IF;
              IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='authenticator') THEN CREATE ROLE authenticator NOLOGIN; END IF;
              IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='supabase_auth_admin') THEN CREATE ROLE supabase_auth_admin NOLOGIN; END IF;
              IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='supabase_storage_admin') THEN CREATE ROLE supabase_storage_admin NOLOGIN; END IF;
            END $$;
            """;

        var (code, output) = await RunProcessAsync(
            psql, [localUrl, "-v", "ON_ERROR_STOP=1", "-q", "-c", sql], ct);
        LogProcessOutput("psql", output);
        if (code != 0)
        {
            Info("CẢNH BÁO: tạo role lỗi (user có thể không phải superuser) — vẫn chạy pg_restore, " +
                 "lỗi POLICY/GRANT nếu có sẽ ở log pg_restore.");
        }
    }

    private void PruneOldBackups()
    {
        var keep = Math.Max(1, _opts.Keep);
        var files = new DirectoryInfo(BackupDirFullPath)
            .GetFiles("tuvung-public-*.dump")
            .OrderByDescending(f => f.LastWriteTimeUtc)
            .Skip(keep)
            .ToList();
        foreach (var f in files)
        {
            Info($"Xoá bản cũ: {f.Name}");
            f.Delete();
            var sidecar = f.FullName + ".sha256";
            if (File.Exists(sidecar)) File.Delete(sidecar);
        }
    }

    private static async Task<(int ExitCode, string Output)> RunProcessAsync(
        string exe, IEnumerable<string> arguments, CancellationToken ct)
    {
        var psi = new ProcessStartInfo
        {
            FileName = exe,
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true,
        };
        foreach (var a in arguments) psi.ArgumentList.Add(a);

        using var process = Process.Start(psi)
            ?? throw new InvalidOperationException($"Không khởi động được tiến trình: {exe}");

        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromMinutes(30));

        var stdoutTask = process.StandardOutput.ReadToEndAsync(timeout.Token);
        var stderrTask = process.StandardError.ReadToEndAsync(timeout.Token);
        try
        {
            await process.WaitForExitAsync(timeout.Token);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            process.Kill(entireProcessTree: true);
            throw new TimeoutException($"Tiến trình quá 30 phút: {exe}");
        }

        var stdout = await stdoutTask;
        var stderr = await stderrTask;
        var output = (stdout + stderr).Trim();
        return (process.ExitCode, output.Length > 0 ? output : "(không có output)");
    }

    private void LogProcessOutput(string tool, string output)
    {
        foreach (var line in output.Split('\n', StringSplitOptions.RemoveEmptyEntries))
        {
            logger.LogInformation("{Tool}: {Line}", tool, line.TrimEnd('\r'));
        }
    }

    private void Info(string message)
    {
        logger.LogInformation("{Message}", message);
        WriteFileLog(message);
    }

    private void Fail(string message)
    {
        logger.LogError("{Message}", message);
        WriteFileLog("LỖI: " + message);
    }

    // Log file cạnh các bản dump — cửa sổ app đọc lại đúng file này để hiển thị.
    private void WriteFileLog(string message)
    {
        try
        {
            var line = $"[{DateTime.Now:yyyy-MM-dd HH:mm:ss}] {message}{Environment.NewLine}";
            lock (this)
            {
                File.AppendAllText(
                    Path.Combine(BackupDirFullPath, "service-sync.log"), line, Encoding.UTF8);
            }
        }
        catch
        {
            // Log file chỉ là tiện ích tra cứu phụ — không để lỗi ghi log làm chết lượt đồng bộ.
        }
    }
}
