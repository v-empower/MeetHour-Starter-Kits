package io.meethour.starterkit.kit;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

/**
 * The kit's settings (contract/kit-api.md › Environment). They come from the process environment (docker compose
 * passes the kit folder's .env) or, without Docker (./mvnw spring-boot:run in web/), from the kit folder's .env one
 * level up, read the way docker compose reads it: KEY=value lines, values unquoted or in quotes, "#" starts a comment
 * only at the start of a line or after a space (KIT_BRAND_PRIMARY=#0ea5e9 is a colour), spaces need no quotes
 * (KIT_BRAND_NAME=Bright Dental). Values already set (the environment, system properties) win.
 */
@Component
public class KitEnv {

    private static final Pattern KEY = Pattern.compile("^[A-Za-z_][A-Za-z0-9_.]*$");

    private final Environment environment;
    private final Map<String, String> kitFolder;
    private final Map<String, String> overrides = new ConcurrentHashMap<>();

    public KitEnv(Environment environment) {
        this.environment = environment;
        this.kitFolder = loadKitFolder(Path.of("").toAbsolutePath().getParent());
    }

    /** The value of a setting, trimmed; "" when it is not set. */
    public String get(String key) {
        String value = overrides.get(key);
        if (value == null) {
            value = environment != null ? environment.getProperty(key) : System.getenv(key);
        }
        if (value == null) {
            value = kitFolder.get(key);
        }
        return value == null ? "" : value.trim();
    }

    /** Tests: set a value over everything else ("" counts as set and empty). */
    public void set(String key, String value) {
        overrides.put(key, value == null ? "" : value);
    }

    /** Tests: forget the values set with {@link #set}. */
    public void clear() {
        overrides.clear();
    }

    /** The kit folder's .env when this app runs inside a kit (the folder holds docker-compose.yml). */
    public static Map<String, String> loadKitFolder(Path folder) {
        if (folder == null || !Files.isRegularFile(folder.resolve("docker-compose.yml")) || !Files.isReadable(folder.resolve(".env"))) {
            return Map.of();
        }
        try {
            return parse(Files.readString(folder.resolve(".env"), StandardCharsets.UTF_8));
        } catch (IOException e) {
            return Map.of();
        }
    }

    public static Map<String, String> parse(String contents) {
        Map<String, String> out = new LinkedHashMap<>();
        for (String raw : contents.split("\\r\\n|\\n|\\r")) {
            String line = raw.trim();
            if (line.isEmpty() || line.charAt(0) == '#') {
                continue;
            }
            if (line.startsWith("export ")) {
                line = line.substring(7).stripLeading();
            }
            int eq = line.indexOf('=');
            if (eq < 0) {
                continue;
            }
            String key = line.substring(0, eq).trim();
            if (!KEY.matcher(key).matches()) {
                continue;
            }
            out.put(key, value(line.substring(eq + 1).stripLeading()));
        }
        return out;
    }

    private static String value(String raw) {
        char quote = raw.isEmpty() ? 0 : raw.charAt(0);
        if (quote == '"' || quote == '\'') {
            int end = raw.indexOf(quote, 1);
            if (end > 0) {
                String inner = raw.substring(1, end);
                return quote == '"' ? inner.replace("\\n", "\n").replace("\\\"", "\"").replace("\\\\", "\\") : inner;
            }
        }
        return raw.replaceAll("\\s+#.*$", "").stripTrailing();
    }
}
