namespace TuvungSyncService;

/// <summary>
/// Cấu hình đọc từ appsettings.json (mục "Sync") và ghi đè bằng biến môi trường:
/// SUPABASE_DB_URL, LOCAL_DB_URL, PG_BIN (đặt ở cấp máy hoặc trỏ vào thư mục cài).
/// </summary>
public sealed class SyncOptions
{
    /// <summary>Chu kỳ đồng bộ tính bằng giờ. Mặc định 6 giờ.</summary>
    public double IntervalHours { get; set; } = 6;

    /// <summary>Chạy ngay một lượt khi service khởi động (trước chu kỳ đầu tiên).</summary>
    public bool RunOnStart { get; set; } = true;

    /// <summary>
    /// Connection string Supabase — BẮT BUỘC Session pooler cổng 5432.
    /// Để trống trong code và điền vào appsettings.json cạnh exe (file bị gitignore)
    /// hoặc biến môi trường SUPABASE_DB_URL. Tuyệt đối không commit giá trị thật.
    /// </summary>
    public string? SupabaseDbUrl { get; set; }

    /// <summary>Đích restore local. Mặc định DB tuvung_restore ở localhost.</summary>
    public string LocalDbUrl { get; set; } =
        "postgresql://postgres:postgres@localhost:5432/tuvung_restore";

    /// <summary>Thư mục chứa pg_dump.exe/pg_restore.exe/psql.exe. Trống = tự dò C:\Program Files\PostgreSQL\*</summary>
    public string? PgBin { get; set; }

    /// <summary>Thư mục chứa file .dump (tương đối theo thư mục exe nếu không phải đường dẫn tuyệt đối).</summary>
    public string BackupDir { get; set; } = "backups";

    /// <summary>Số bản dump gần nhất được giữ lại (xoá cũ hơn sau khi lượt mới verify đạt).</summary>
    public int Keep { get; set; } = 5;
}
