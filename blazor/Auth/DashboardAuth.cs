using System.Buffers.Text;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using MeetingDashboard.Data;
using Microsoft.AspNetCore.Authentication;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Org.BouncyCastle.Crypto.Generators;

namespace MeetingDashboard.Auth;

/// <summary>Reads and writes the same signed cookie as src/lib/dashboard-auth.ts, so one sign-in works in both apps.</summary>
public class SessionCookie(string secret, bool secure)
{
    public const string Name = "it_dashboard_session";
    static readonly TimeSpan Lifetime = TimeSpan.FromHours(12), RememberedLifetime = TimeSpan.FromDays(30);
    readonly byte[] key = Encoding.UTF8.GetBytes(secret);

    public record Payload(int UserId, long ExpiresAt);

    public void Write(HttpContext context, int userId, bool remember)
    {
        var lifetime = remember ? RememberedLifetime : Lifetime;
        var expiresAt = DateTimeOffset.UtcNow.Add(lifetime).ToUnixTimeMilliseconds();
        var body = Base64Url.EncodeToString(JsonSerializer.SerializeToUtf8Bytes(new Payload(userId, expiresAt), JsonSerializerOptions.Web));
        context.Response.Cookies.Append(Name, $"{body}.{Sign(body)}", new CookieOptions { HttpOnly = true, Secure = secure, SameSite = SameSiteMode.Lax, Path = "/", MaxAge = lifetime });
    }

    public Payload? Read(HttpContext context)
    {
        if (context.Request.Cookies[Name]?.Split('.') is not [var body, var signature]) return null;
        if (!CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(Sign(body)), Encoding.UTF8.GetBytes(signature))) return null;
        try
        {
            var payload = JsonSerializer.Deserialize<Payload>(Base64Url.DecodeFromChars(body), JsonSerializerOptions.Web);
            return payload is not null && payload.ExpiresAt > DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() ? payload : null;
        }
        catch (Exception error) when (error is JsonException or FormatException) { return null; }
    }

    string Sign(string body) => Base64Url.EncodeToString(HMACSHA256.HashData(key, Encoding.UTF8.GetBytes(body)));
}

public static class PasswordHash
{
    /// <summary>Checks a hash made by src/lib/dashboard-users.ts. The salt is used as text and is not decoded.</summary>
    public static bool Verify(string password, string encoded)
    {
        if (encoded.Split('$') is not ["scrypt", var salt, var hash]) return false;
        var actual = SCrypt.Generate(Encoding.UTF8.GetBytes(password), Encoding.UTF8.GetBytes(salt), 16384, 8, 1, 64);
        return CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(Base64Url.EncodeToString(actual)), Encoding.UTF8.GetBytes(hash));
    }
}

public class SessionHandler(IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger, UrlEncoder encoder, SessionCookie cookie, IDbContextFactory<DashboardDb> factory)
    : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    public const string Scheme_ = "Session";

    protected override async Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        if (cookie.Read(Context) is not { } session) return AuthenticateResult.NoResult();
        await using var db = await factory.CreateDbContextAsync();
        var user = await db.Users.AsNoTracking().Include(u => u.Department).SingleOrDefaultAsync(u => u.Id == session.UserId && u.IsActive && u.Department.IsActive);
        if (user is null) return AuthenticateResult.NoResult();
        var identity = new ClaimsIdentity([new("id", $"{user.Id}"), new("expires", $"{session.ExpiresAt}"), new(ClaimTypes.Name, user.DisplayName), new(ClaimTypes.Role, user.Role), new("department", user.Department.Code)], Scheme_);
        return AuthenticateResult.Success(new(new ClaimsPrincipal(identity), Scheme_));
    }

    protected override Task HandleChallengeAsync(AuthenticationProperties properties)
    {
        Response.Redirect("/login");
        return Task.CompletedTask;
    }
}
