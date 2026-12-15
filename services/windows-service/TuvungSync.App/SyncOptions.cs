namespace TuvungSync.App;

/// <summary>
/// Cấu hình đọc từ appsettings.json (mục "Sync") và ghi đè bằng biến môi trường:
/// SUPABASE_DB_URL, LOCAL_DB_URL, PG_BIN (đặt ở cấp máy hoặc trỏ vào thư mục cài).
/// </summary>
public sealed class SyncOptions
{
    /// <summary>Chu kỳ đồng bộ tính bằng giờ. Mặc định 6 giờ.</summary>
    public double IntervalHours { get; set; } = 6;

    /// <summary>Chạy ngay một lượt khi app khởi động (trước chu kỳ đầu tiên).</summary>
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

    /// <summary>
    /// true = chạy vào các giờ cố định trong <see cref="ScheduleTimes"/> vào các thứ trong
    /// <see cref="ScheduleDays"/>; false = chạy mỗi <see cref="IntervalHours"/> giờ như cũ.
    /// </summary>
    public bool UseFixedSchedule { get; set; }

    /// <summary>Các mốc giờ đồng bộ theo định dạng "HH:mm" (ví dụ "02:00", "14:30").</summary>
    public List<string> ScheduleTimes { get; set; } = new() { "02:00" };

    /// <summary>Các thứ áp dụng lịch cố định: "Mon".."Sun". Trống = mọi ngày.</summary>
    public List<string> ScheduleDays { get; set; } = new()
    {
        "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"
    };

    /// <summary>
    /// Nếu máy ngủ/tắt đúng mốc giờ, chạy bù ngay khi tiến trình chạy lại (hoặc khi delay
    /// chờ mốc đó kết thúc muộn sau khi máy thức dậy). Mặc định bật.
    /// </summary>
    public bool RunMissedOnWake { get; set; } = true;

    public SyncOptions Clone() => new()
    {
        IntervalHours = IntervalHours,
        RunOnStart = RunOnStart,
        SupabaseDbUrl = SupabaseDbUrl,
        LocalDbUrl = LocalDbUrl,
        PgBin = PgBin,
        BackupDir = BackupDir,
        Keep = Keep,
        UseFixedSchedule = UseFixedSchedule,
        ScheduleTimes = ScheduleTimes is null ? new List<string>() : new List<string>(ScheduleTimes),
        ScheduleDays = ScheduleDays is null ? new List<string>() : new List<string>(ScheduleDays),
        RunMissedOnWake = RunMissedOnWake,
    };

    public static IReadOnlyList<TimeSpan> ParseScheduleTimes(IEnumerable<string>? values)
    {
        var result = new List<TimeSpan>();
        foreach (var raw in values ?? Enumerable.Empty<string>())
        {
            var text = (raw ?? "").Trim();
            if (text.Length == 0) continue;
            var parts = text.Split(':');
            if (parts.Length is < 2 or > 3) continue;
            if (!int.TryParse(parts[0], out var hour) || !int.TryParse(parts[1], out var minute)) continue;
            var second = 0;
            if (parts.Length == 3 && !int.TryParse(parts[2], out second)) continue;
            if (hour is < 0 or > 23 || minute is < 0 or > 59 || second is < 0 or > 59) continue;
            result.Add(new TimeSpan(hour, minute, second));
        }

        return result.Distinct().OrderBy(t => t).ToList();
    }

    public IReadOnlyList<DayOfWeek> ParsedScheduleDays()
    {
        var map = new Dictionary<string, DayOfWeek>(StringComparer.OrdinalIgnoreCase)
        {
            ["Mon"] = DayOfWeek.Monday,
            ["Monday"] = DayOfWeek.Monday,
            ["Tue"] = DayOfWeek.Tuesday,
            ["Tuesday"] = DayOfWeek.Tuesday,
            ["Wed"] = DayOfWeek.Wednesday,
            ["Wednesday"] = DayOfWeek.Wednesday,
            ["Thu"] = DayOfWeek.Thursday,
            ["Thursday"] = DayOfWeek.Thursday,
            ["Fri"] = DayOfWeek.Friday,
            ["Friday"] = DayOfWeek.Friday,
            ["Sat"] = DayOfWeek.Saturday,
            ["Saturday"] = DayOfWeek.Saturday,
            ["Sun"] = DayOfWeek.Sunday,
            ["Sunday"] = DayOfWeek.Sunday,
            ["T2"] = DayOfWeek.Monday,
            ["T3"] = DayOfWeek.Tuesday,
            ["T4"] = DayOfWeek.Wednesday,
            ["T5"] = DayOfWeek.Thursday,
            ["T6"] = DayOfWeek.Friday,
            ["T7"] = DayOfWeek.Saturday,
            ["CN"] = DayOfWeek.Sunday,
        };

        var parsed = new HashSet<DayOfWeek>();
        foreach (var raw in ScheduleDays ?? new List<string>())
        {
            if (map.TryGetValue((raw ?? "").Trim(), out var day)) parsed.Add(day);
        }

        return parsed.Count == 0 ? Enum.GetValues<DayOfWeek>() : parsed.OrderBy(d => d).ToList();
    }

    /// <summary>Mốc đồng bộ cố định tiếp theo lớn hơn <paramref name="from"/>, hoặc null nếu không có lịch hợp lệ.</summary>
    public DateTime? GetNextScheduledRun(DateTime from)
    {
        if (!UseFixedSchedule) return null;
        var times = ParseScheduleTimes(ScheduleTimes);
        if (times.Count == 0) return null;
        var days = ParsedScheduleDays().ToHashSet();

        for (var offset = 0; offset <= 14; offset++)
        {
            var date = from.Date.AddDays(offset);
            if (!days.Contains(date.DayOfWeek)) continue;
            foreach (var time in times)
            {
                var candidate = date.Add(time);
                if (candidate > from) return candidate;
            }
        }

        return null;
    }

    /// <summary>Mốc đồng bộ cố định gần nhất nhỏ hơn hoặc bằng <paramref name="from"/> trong 7 ngày qua.</summary>
    public DateTime? GetLastScheduledRun(DateTime from)
    {
        if (!UseFixedSchedule) return null;
        var times = ParseScheduleTimes(ScheduleTimes);
        if (times.Count == 0) return null;
        var days = ParsedScheduleDays().ToHashSet();
        var descending = times.OrderByDescending(t => t).ToList();

        for (var offset = 0; offset <= 7; offset++)
        {
            var date = from.Date.AddDays(-offset);
            if (!days.Contains(date.DayOfWeek)) continue;
            foreach (var time in descending)
            {
                var candidate = date.Add(time);
                if (candidate <= from) return candidate;
            }
        }

        return null;
    }
}
