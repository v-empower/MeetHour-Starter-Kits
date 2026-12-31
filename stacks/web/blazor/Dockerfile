# Meet Hour starter kit: Blazor Web App + kit API. docker compose up (from the kit folder) builds and runs it on
# http://localhost:5090. Data: SQLite and the app's keys in /app/data (a volume in docker-compose.yml).
FROM mcr.microsoft.com/dotnet/sdk:10.0-alpine AS build
WORKDIR /src
COPY MeetHourKit.csproj ./
RUN dotnet restore MeetHourKit.csproj
COPY . .
RUN dotnet publish MeetHourKit.csproj -c Release -o /app --no-restore -p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:10.0-alpine AS run
# tzdata: the bookable times are in KIT_TIMEZONE. The kit formats everything culture-invariant, so no ICU is needed.
RUN apk add --no-cache tzdata
WORKDIR /app
ENV ASPNETCORE_HTTP_PORTS=5090 DOTNET_SYSTEM_GLOBALIZATION_INVARIANT=true DOTNET_NOLOGO=1
COPY --from=build /app ./
# The image's non-root user (app, uid $APP_UID) owns the data folder.
RUN mkdir -p /app/data && chown "$APP_UID" /app/data
USER $APP_UID
EXPOSE 5090
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 CMD wget -qO- http://127.0.0.1:5090/api/kit/health || exit 1
ENTRYPOINT ["dotnet", "MeetHourKit.dll"]
