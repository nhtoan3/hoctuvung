using System.IO;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace TuvungSync.App;

/// <summary>
/// Đọc/ghi appsettings.json của app (mục "Sync").
/// Ưu tiên: biến môi trường TUVUNG_SYNC_CONFIG -> appsettings.json cạnh exe ->
/// %ProgramData%\Tuvung\appsettings.json khi exe nằm trong Program Files.
/// </summary>
public sealed class SyncConfigStore
{
    private static readonly JsonSerializerOptions SerializerOptions = new()
    {
        PropertyNameCaseInsensitive = true,
        WriteIndented = true,
    };

    public string ConfigPath { get; }

    public SyncConfigStore()
    {
        ConfigPath = ResolveConfigPath();
    }

    public (SyncOptions Options, string Path) Load()
    {
        if (!File.Exists(ConfigPath))
        {
            return (CreateDefaultOptions(), ConfigPath);
        }

        var options = CreateDefaultOptions();
        using var doc = JsonDocument.Parse(File.ReadAllText(ConfigPath));
        if (doc.RootElement.TryGetProperty("Sync", out var sync))
        {
            var parsed = JsonSerializer.Deserialize<SyncOptions>(sync.GetRawText(), SerializerOptions);
            if (parsed is not null)
            {
                options = parsed.NormalizeDefaults();
            }
        }

        return (options, ConfigPath);
    }

    public void Save(SyncOptions options)
    {
        var directory = Path.GetDirectoryName(ConfigPath);
        if (!string.IsNullOrWhiteSpace(directory))
        {
            Directory.CreateDirectory(directory);
        }

        JsonObject root;
        if (File.Exists(ConfigPath))
        {
            try
            {
                root = JsonNode.Parse(File.ReadAllText(ConfigPath))?.AsObject() ?? new JsonObject();
            }
            catch
            {
                root = new JsonObject();
            }
        }
        else
        {
            root = new JsonObject();
        }

        root["Logging"] ??= JsonNode.Parse(
            """{"LogLevel":{"Default":"Information","Microsoft.Hosting.Lifetime":"Information"}}""");

        root["Sync"] = JsonSerializer.SerializeToNode(options.NormalizeDefaults(), SerializerOptions);

        var tmpPath = ConfigPath + ".tmp";
        File.WriteAllText(tmpPath, root.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));
        File.Move(tmpPath, ConfigPath, true);
    }

    private static string ResolveConfigPath()
    {
        var fromEnv = Environment.GetEnvironmentVariable("TUVUNG_SYNC_CONFIG");
        if (!string.IsNullOrWhiteSpace(fromEnv))
        {
            return Path.GetFullPath(fromEnv);
        }

        var besideExe = Path.Combine(AppContext.BaseDirectory, "appsettings.json");
        if (File.Exists(besideExe))
        {
            return besideExe;
        }

        var programData = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
            "Tuvung",
            "appsettings.json");
        if (File.Exists(programData) || IsUnderProgramFiles(AppContext.BaseDirectory))
        {
            return programData;
        }

        return besideExe;
    }

    private static SyncOptions CreateDefaultOptions()
    {
        var options = new SyncOptions();
        if (IsUnderProgramFiles(AppContext.BaseDirectory))
        {
            options.BackupDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
                "Tuvung",
                "backups");
        }

        return options.NormalizeDefaults();
    }

    private static bool IsUnderProgramFiles(string path)
    {
        var roots = new[]
        {
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
        };

        return roots.Any(root =>
            !string.IsNullOrWhiteSpace(root) &&
            path.StartsWith(root, StringComparison.OrdinalIgnoreCase));
    }
}

public static class SyncOptionsExtensions
{
    public static SyncOptions NormalizeDefaults(this SyncOptions options)
    {
        options.IntervalHours = options.IntervalHours <= 0 ? 6 : options.IntervalHours;
        options.Keep = options.Keep <= 0 ? 5 : options.Keep;
        options.LocalDbUrl = string.IsNullOrWhiteSpace(options.LocalDbUrl)
            ? "postgresql://postgres:postgres@localhost:5432/tuvung_restore"
            : options.LocalDbUrl;
        options.BackupDir = string.IsNullOrWhiteSpace(options.BackupDir) ? "backups" : options.BackupDir;
        options.ScheduleTimes ??= new List<string>();
        if (options.ScheduleDays is null || options.ScheduleDays.Count == 0)
        {
            options.ScheduleDays = new List<string> { "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun" };
        }

        return options;
    }
}
