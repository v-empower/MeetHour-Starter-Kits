# Meet Hour starter kit: ASP.NET Core web app + kit API. docker compose up (from the kit folder) builds and runs it on
# http://localhost:5000. Data: the JSON store in /app/data (a volume in docker-compose.yml).
FROM mcr.microsoft.com/dotnet/sdk:8.0-alpine AS build
WORKDIR /src
COPY MeetHourKit.csproj ./
RUN dotnet restore MeetHourKit.csproj
COPY . .
RUN dotnet publish MeetHourKit.csproj -c Release -o /app --no-restore -p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:8.0-alpine AS run
# tzdata: the bookable times are in KIT_TIMEZONE. The kit formats everything culture-invariant, so no ICU is needed.
RUN apk add --no-cache tzdata
WORKDIR /app
ENV ASPNETCORE_URLS=http://0.0.0.0:5000 DOTNET_SYSTEM_GLOBALIZATION_INVARIANT=true DOTNET_NOLOGO=1
COPY --from=build /app ./
COPY --from=build /src/kit.config.json ./kit.config.json
COPY --from=build /src/kit ./kit
COPY --from=build /src/wwwroot/themes ./wwwroot/themes
# The image's non-root user (app, uid $APP_UID) owns the data folder.
RUN mkdir -p /app/data && chown "$APP_UID" /app/data
USER $APP_UID
EXPOSE 5000
HEALTHCHECK --interval=10s --timeout=3s --start-period=15s --retries=5 CMD wget -qO- http://127.0.0.1:5000/api/kit/health || exit 1
ENTRYPOINT ["dotnet", "MeetHourKit.dll"]
