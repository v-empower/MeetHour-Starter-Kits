package io.meethour.starterkit.web;

import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

/** Root-relative URL of a file in src/main/resources/static, with a hash of its content so browsers fetch a changed file again. */
@Component("assets")
public class Assets {

    private final Map<String, String> urls = new ConcurrentHashMap<>();

    public String url(String path) {
        return urls.computeIfAbsent(path, p -> {
            String clean = p.replaceFirst("^/", "");
            ClassPathResource file = new ClassPathResource("static/" + clean);
            try (InputStream in = file.getInputStream()) {
                byte[] digest = MessageDigest.getInstance("SHA-256").digest(in.readAllBytes());
                return "/" + clean + "?v=" + HexFormat.of().formatHex(digest).substring(0, 10);
            } catch (IOException | NoSuchAlgorithmException e) {
                return "/" + clean;
            }
        });
    }
}
