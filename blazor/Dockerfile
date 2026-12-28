FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY MeetingDashboard.csproj ./
RUN dotnet restore
COPY . .
RUN dotnet publish --no-restore -c Release -o /out

# The default image, because Alpine has no time zones or language data, and this app needs both.
FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
# The same user id as the Next.js image, because both apps write to the uploads volume.
RUN groupadd --gid 1001 dashboard && useradd --uid 1001 --gid 1001 --create-home dashboard \
    && install -d -o dashboard -g dashboard /app/uploads /home/dashboard/.aspnet/DataProtection-Keys
COPY --from=build /out ./
USER dashboard
EXPOSE 8080
ENTRYPOINT ["dotnet", "MeetingDashboard.dll"]
