using System.Globalization;
using System.Security.Cryptography;
using MeetingDashboard.Auth;
using MeetingDashboard.Components;
using MeetingDashboard.Data;
using Microsoft.AspNetCore.Authentication;
using Microsoft.EntityFrameworkCore;

// Fixed, so dates never follow the server's locale (a Thai locale would show Buddhist years).
CultureInfo.DefaultThreadCurrentCulture = CultureInfo.DefaultThreadCurrentUICulture = CultureInfo.GetCultureInfo("en-GB");

var builder = WebApplication.CreateBuilder(args);
var development = builder.Environment.IsDevelopment();

var secret = builder.Configuration["DASHBOARD_SESSION_SECRET"];
if (string.IsNullOrEmpty(secret) && development) secret = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
if (secret is not { Length: >= 32 }) throw new InvalidOperationException("Set DASHBOARD_SESSION_SECRET to at least 32 characters.");
var uploads = builder.Configuration["UPLOAD_DIR"] is { Length: > 0 } folder ? folder : throw new InvalidOperationException("Set UPLOAD_DIR to the folder with the uploaded photos.");

builder.Services.AddSingleton(new SessionCookie(secret, secure: !development && builder.Configuration["DASHBOARD_COOKIE_SECURE"] != "false"));
builder.Services.AddDbContextFactory<DashboardDb>(options => options.UseNpgsql(builder.Configuration.GetConnectionString("Dashboard"), postgres => postgres
    .MapEnum<ProjectState>("project_status")
    .MapEnum<TaskState>("project_task_status")
    .MapEnum<Section>("activity_section")
    .MapEnum<WorkArea>("activity_category")
    .MapEnum<Severity>("issue_severity")
    .MapEnum<IssueState>("issue_state")));
builder.Services.AddSingleton<DailyReportReader>();
builder.Services.AddSingleton(services => ActivatorUtilities.CreateInstance<PhotoStore>(services, Path.GetFullPath(uploads, builder.Environment.ContentRootPath)));
builder.Services.AddSingleton<PhotoWriter>();
builder.Services.AddSingleton<CctvWriter>();
builder.Services.AddSingleton<CsrWriter>();
builder.Services.AddSingleton<MonthlyReportReader>();
builder.Services.AddSingleton<MonthlyReportWriter>();
builder.Services.AddSingleton<ProjectWriter>();
builder.Services.AddSingleton<SectionWriter>();
builder.Services.AddSingleton<DayCopier>();
builder.Services.AddHostedService(services => services.GetRequiredService<DayCopier>());
builder.Services.AddAuthentication(SessionHandler.Scheme_).AddScheme<AuthenticationSchemeOptions, SessionHandler>(SessionHandler.Scheme_, null);
builder.Services.AddAuthorization();
builder.Services.AddCascadingAuthenticationState();
builder.Services.AddRazorComponents().AddInteractiveServerComponents();

var app = builder.Build();

if (!development) app.UseExceptionHandler("/Error", createScopeForErrors: true);
app.UseStatusCodePagesWithReExecute("/not-found", createScopeForStatusCodePages: true);
app.UseAuthentication();
app.UseAuthorization();
app.UseAntiforgery();

app.MapStaticAssets();
app.MapGet("/", (HttpContext context) => Results.Redirect($"/dashboard/{Uri.EscapeDataString(context.User.FindFirst("department")!.Value)}")).RequireAuthorization();
app.MapGet("/api/images/{name}", (string name, HttpContext context, PhotoStore store) => store.SendAsync(name, context)).RequireAuthorization();
// The cookie is SameSite=Lax, so another site cannot send this request with it.
app.MapPost("/logout", (HttpContext context) =>
{
    context.Response.Cookies.Delete(SessionCookie.Name);
    return Results.Redirect("/login");
});
app.MapRazorComponents<App>().AddInteractiveServerRenderMode();

app.Run();
