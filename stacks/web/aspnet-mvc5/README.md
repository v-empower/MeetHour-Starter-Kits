# ASP.NET MVC 5: not offered as a starter kit

ASP.NET MVC 5 needs Windows: the .NET Framework 4.x with IIS or IIS Express. It cannot be built or run on Linux or
macOS, in Docker on Linux, or in this repository's CI, so a kit for it could not be verified the way every other kit
is (tests, `docker compose up`, the smoke test for all 18 use cases, every theme). It is listed as **parked**.

Use the **ASP.NET Core** kit instead (`stacks/web/aspnet-core`): C#, the same controllers-and-views style, and it runs
on Windows, macOS and Linux, with `docker compose up`. Moving an MVC 5 app to ASP.NET Core is Microsoft's recommended
path; the kit's Meet Hour client (access token, schedule meeting, Generate JWT for app users, webhooks) ports back to an
MVC 5 controller unchanged, since it only uses `HttpClient` and JSON.
