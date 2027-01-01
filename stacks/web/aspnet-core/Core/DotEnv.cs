// The kit folder's .env (next to docker-compose.yml), read the way docker compose reads it, so the same file works with
// and without Docker: KEY=value lines, values unquoted or in quotes, "#" starts a comment only at the start of a line or
// after a space (KIT_BRAND_PRIMARY=#0ea5e9 is a colour), spaces need no quotes (KIT_BRAND_NAME=Bright Dental).
using System.Text.RegularExpressions;

namespace MeetHourKit;

public static partial class DotEnv
{
    [GeneratedRegex(@"^[A-Za-z_][A-Za-z0-9_.]*$")]
    private static partial Regex KeyPattern();

    [GeneratedRegex(@"\s+#.*$")]
    private static partial Regex TrailingComment();

    public static Dictionary<string, string> Parse(string contents)
    {
        var values = new Dictionary<string, string>();
        foreach (var rawLine in contents.Split(["\r\n", "\n", "\r"], StringSplitOptions.None))
        {
            var line = rawLine.Trim();
            if (line.Length == 0 || line[0] == '#') continue;
            if (line.StartsWith("export ", StringComparison.Ordinal)) line = line[7..].TrimStart();
            var eq = line.IndexOf('=');
            if (eq < 0) continue;
            var key = line[..eq].Trim();
            if (!KeyPattern().IsMatch(key)) continue;
            values[key] = Value(line[(eq + 1)..].TrimStart());
        }
        return values;
    }

    private static string Value(string raw)
    {
        var quote = raw.Length > 0 ? raw[0] : '\0';
        if (quote is '"' or '\'')
        {
            var end = raw.IndexOf(quote, 1);
            if (end > 0)
            {
                var inner = raw[1..end];
                return quote == '"' ? inner.Replace("\\n", "\n").Replace("\\\"", "\"").Replace("\\\\", "\\") : inner;
            }
        }
        return TrailingComment().Replace(raw, "").TrimEnd();
    }

    /**
     * Without Docker (cd web && dotnet run) the kit folder's .env is one level up from the app. Its values are added to
     * the process environment when they are not set yet: what is set already (the shell, Docker) wins.
     */
    public static void LoadKitFolder(string appFolder)
    {
        var kitFolder = Path.GetDirectoryName(Path.GetFullPath(appFolder).TrimEnd(Path.DirectorySeparatorChar));
        if (kitFolder is null || !File.Exists(Path.Combine(kitFolder, "docker-compose.yml"))) return;
        var file = Path.Combine(kitFolder, ".env");
        if (!File.Exists(file)) return;
        foreach (var (key, value) in Parse(File.ReadAllText(file)))
        {
            if (Environment.GetEnvironmentVariable(key) is null) Environment.SetEnvironmentVariable(key, value);
        }
    }
}
