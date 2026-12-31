package io.meethour.starterkit.web;

import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import jakarta.servlet.ServletContext;

/** Root-relative URL of a file in the web root (src/main/webapp), with a hash of its content so browsers fetch a changed file again. */
public final class Assets {

    private final ServletContext context;
    private final Map<String, String> urls = new ConcurrentHashMap<>();

    public Assets(ServletContext context) {
        this.context = context;
    }

    /** "css/kit.css" → "/css/kit.css?v=3f9a1c2b7d" (used by the JSPs as ${assets.url('css/kit.css')}). */
    public String url(String path) {
        return urls.computeIfAbsent(path, p -> {
            String clean = p.replaceFirst("^/", "");
            try (InputStream in = context.getResourceAsStream("/" + clean)) {
                if (in == null) {
                    return "/" + clean;
                }
                byte[] digest = MessageDigest.getInstance("SHA-256").digest(in.readAllBytes());
                return "/" + clean + "?v=" + HexFormat.of().formatHex(digest).substring(0, 10);
            } catch (IOException | NoSuchAlgorithmException e) {
                return "/" + clean;
            }
        });
    }
}
