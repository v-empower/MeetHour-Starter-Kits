package kit

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

// The kit folder's .env (next to docker-compose.yml), read the way docker compose reads it, so the same file works with
// and without Docker: KEY=value lines, values unquoted or in quotes, "#" starts a comment only at the start of a line or
// after a space (KIT_BRAND_PRIMARY=#0ea5e9 is a colour), spaces need no quotes (KIT_BRAND_NAME=Bright Dental).

var (
	envKey     = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_.]*$`)
	envComment = regexp.MustCompile(`\s+#.*$`)
	envLines   = regexp.MustCompile(`\r\n|\n|\r`)
)

// LoadEnvFiles reads this app's own .env, then the kit folder's .env (only when docker-compose.yml is next to it).
// Values already set (the environment, docker compose) win.
func LoadEnvFiles(root string) {
	loadEnvFile(filepath.Join(root, ".env"))
	parent := filepath.Dir(root)
	if _, err := os.Stat(filepath.Join(parent, "docker-compose.yml")); err == nil {
		loadEnvFile(filepath.Join(parent, ".env"))
	}
}

func loadEnvFile(path string) {
	data, err := os.ReadFile(path)
	if err != nil {
		return
	}
	for key, value := range parseEnv(string(data)) {
		if _, set := os.LookupEnv(key); !set {
			_ = os.Setenv(key, value)
		}
	}
}

// parseEnv reads KEY=value lines.
func parseEnv(contents string) map[string]string {
	out := map[string]string{}
	for _, line := range envLines.Split(contents, -1) {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		if rest, ok := strings.CutPrefix(line, "export "); ok {
			line = strings.TrimLeft(rest, " \t")
		}
		key, raw, ok := strings.Cut(line, "=")
		key = strings.TrimSpace(key)
		if !ok || !envKey.MatchString(key) {
			continue
		}
		out[key] = envValue(strings.TrimLeft(raw, " \t"))
	}
	return out
}

func envValue(raw string) string {
	if raw != "" && (raw[0] == '"' || raw[0] == '\'') {
		quote := raw[0]
		if end := strings.IndexByte(raw[1:], quote); end >= 0 {
			inner := raw[1 : end+1]
			if quote == '"' {
				inner = strings.NewReplacer(`\\`, `\`, `\n`, "\n", `\"`, `"`).Replace(inner)
			}
			return inner
		}
	}
	return strings.TrimRight(envComment.ReplaceAllString(raw, ""), " \t")
}
