// HadiSyncServer: a box of files for HadiBrowser's sync.
//
// The server NEVER sees a key or readable data: the browser seals every file (AES-256-GCM) before it sends it.
// The server only (1) checks the token, (2) stores / returns bytes, (3) refuses an overwrite of a file that changed meanwhile.
//
//   GET  /v1/ping                      -> { service: "HadiSyncServer", v: 1 }
//   GET  /v1/files                     -> [ { name, size, etag } ]
//   GET  /v1/files/{name}              -> the bytes (+ ETag)
//   PUT  /v1/files/{name}              -> store.  If-None-Match: *  = only if it does not exist yet
//                                                 If-Match: "etag"  = only if it is still that version, else 412
// Names: letters, digits, _ and -, ending with .hsync or .json (nothing else is ever written, no folders).
using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

var builder = WebApplication.CreateBuilder(args);
var conf = builder.Configuration.GetSection("HadiSync");
var token = conf["Token"] ?? "";
var dataDir = Path.GetFullPath(conf["DataDir"] ?? "data", builder.Environment.ContentRootPath);
var maxBytes = conf.GetValue<long?>("MaxFileBytes") ?? 64L * 1024 * 1024;

if (token.Length < 32 || token.StartsWith("CHANGE-ME", StringComparison.Ordinal))
{
    Console.Error.WriteLine("HadiSync:Token در appsettings.json باید یک متن تصادفی حداقل ۳۲ حرفی باشد (مقدار پیش‌فرض را عوض کن).");
    return 1;
}
Directory.CreateDirectory(dataDir);
var tokenHash = SHA256.HashData(Encoding.UTF8.GetBytes(token));
builder.WebHost.ConfigureKestrel(o => o.Limits.MaxRequestBodySize = maxBytes);

var app = builder.Build();

var nameRe = new Regex(@"^[A-Za-z0-9_-]{1,40}\.(hsync|json)$", RegexOptions.Compiled | RegexOptions.CultureInvariant);
var locks = new ConcurrentDictionary<string, SemaphoreSlim>();
var failures = new ConcurrentDictionary<string, (int Count, DateTime Since)>();

static string Etag(byte[] bytes) => Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
static string Unquote(string? v) => (v ?? "").Trim().Trim('"');

// ---- token check for everything under /v1 (constant-time), and a brake against guessing
app.Use(async (ctx, next) =>
{
    if (!ctx.Request.Path.StartsWithSegments("/v1")) { ctx.Response.StatusCode = 404; return; }
    var ip = ctx.Connection.RemoteIpAddress?.ToString() ?? "?";
    if (failures.TryGetValue(ip, out var f) && f.Count >= 20 && DateTime.UtcNow - f.Since < TimeSpan.FromMinutes(10))
    {
        ctx.Response.StatusCode = 429;
        return;
    }
    var h = ctx.Request.Headers.Authorization.ToString();
    var ok = false;
    if (h.StartsWith("Bearer ", StringComparison.Ordinal))
    {
        var got = SHA256.HashData(Encoding.UTF8.GetBytes(h[7..].Trim()));
        ok = CryptographicOperations.FixedTimeEquals(got, tokenHash);
    }
    if (!ok)
    {
        failures.AddOrUpdate(ip, _ => (1, DateTime.UtcNow),
            (_, old) => DateTime.UtcNow - old.Since > TimeSpan.FromMinutes(10) ? (1, DateTime.UtcNow) : (old.Count + 1, old.Since));
        await Task.Delay(300);
        ctx.Response.StatusCode = 401;
        return;
    }
    failures.TryRemove(ip, out _);
    ctx.Response.Headers.CacheControl = "no-store";
    await next();
});

app.MapGet("/v1/ping", () => Results.Json(new { service = "HadiSyncServer", v = 1 }));

app.MapGet("/v1/files", () =>
{
    var list = new List<object>();
    foreach (var path in Directory.EnumerateFiles(dataDir))
    {
        var name = Path.GetFileName(path);
        if (!nameRe.IsMatch(name)) continue; // .tmp / .bak are not listed
        try
        {
            var bytes = File.ReadAllBytes(path);
            list.Add(new { name, size = bytes.Length, etag = Etag(bytes) });
        }
        catch (IOException) { /* being replaced right now: it shows up on the next list */ }
    }
    return Results.Json(list);
});

app.MapGet("/v1/files/{name}", (string name, HttpContext ctx) =>
{
    if (!nameRe.IsMatch(name)) return Results.NotFound();
    var path = Path.Combine(dataDir, name);
    if (!File.Exists(path)) return Results.NotFound();
    byte[] bytes;
    try { bytes = File.ReadAllBytes(path); }
    catch (IOException) { return Results.StatusCode(503); }
    ctx.Response.Headers.ETag = "\"" + Etag(bytes) + "\"";
    return Results.Bytes(bytes, "application/octet-stream");
});

app.MapPut("/v1/files/{name}", async (string name, HttpContext ctx) =>
{
    if (!nameRe.IsMatch(name)) return Results.BadRequest();
    using var ms = new MemoryStream();
    await ctx.Request.Body.CopyToAsync(ms);
    var body = ms.ToArray();
    if (body.Length == 0 || body.Length > maxBytes) return Results.StatusCode(413);

    var gate = locks.GetOrAdd(name, _ => new SemaphoreSlim(1, 1));
    await gate.WaitAsync();
    try
    {
        var path = Path.Combine(dataDir, name);
        var exists = File.Exists(path);
        var ifMatch = ctx.Request.Headers.IfMatch.ToString();
        var ifNone = ctx.Request.Headers.IfNoneMatch.ToString();

        if (ifNone.Trim() == "*" && exists) return Results.StatusCode(412);
        if (ifMatch.Length > 0)
        {
            if (!exists) return Results.StatusCode(412);
            var current = Etag(await File.ReadAllBytesAsync(path));
            if (!string.Equals(Unquote(ifMatch), current, StringComparison.OrdinalIgnoreCase)) return Results.StatusCode(412);
        }
        else if (ifNone.Trim() != "*" && exists)
        {
            return Results.StatusCode(428); // an overwrite must say which version it replaces
        }

        var tmp = path + ".tmp";
        await File.WriteAllBytesAsync(tmp, body);
        if (exists) File.Copy(path, Path.ChangeExtension(path, ".bak"), true); // one older copy stays on the server, in case of trouble
        File.Move(tmp, path, true);
        ctx.Response.Headers.ETag = "\"" + Etag(body) + "\"";
        return Results.Ok();
    }
    finally { gate.Release(); }
});

app.Run();
return 0;
