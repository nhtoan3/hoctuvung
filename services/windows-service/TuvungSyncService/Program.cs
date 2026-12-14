using TuvungSyncService;

var builder = Host.CreateApplicationBuilder(args);

builder.Services.AddWindowsService(options =>
{
    options.ServiceName = "Tuvung Supabase Sync";
});

builder.Services.Configure<SyncOptions>(builder.Configuration.GetSection("Sync"));
builder.Services.AddSingleton<SyncRunner>();
builder.Services.AddHostedService<SyncWorker>();

var host = builder.Build();
host.Run();
