package io.meethour.starterkit.kit;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;

import org.springframework.stereotype.Component;

/**
 * The server's outgoing HTTP calls (Meet Hour, Stripe, the webhook test) with java.net.http.HttpClient. Tests replace
 * the transport to answer for Meet Hour and Stripe and to see the request bodies.
 */
@Component
public class Http {

    public record Response(int status, String body) {
        public boolean ok() {
            return status >= 200 && status < 300;
        }
    }

    @FunctionalInterface
    public interface Transport {
        /** body null: no body (GET). */
        Response send(String method, String url, Map<String, String> headers, String body) throws IOException;
    }

    private static final HttpClient CLIENT = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(8))
            .followRedirects(HttpClient.Redirect.NORMAL)
            .build();

    /** The real network. */
    public static final Transport NETWORK = (method, url, headers, body) -> {
        HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(20));
        headers.forEach(b::header);
        b.method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8));
        try {
            HttpResponse<String> res = CLIENT.send(b.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            return new Response(res.statusCode(), res.body());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IOException("Interrupted", e);
        }
    };

    private volatile Transport transport = NETWORK;

    public Response send(String method, String url, Map<String, String> headers, String body) throws IOException {
        return transport.send(method, url, headers, body);
    }

    /** Tests: answer requests without the network. */
    public void use(Transport transport) {
        this.transport = transport == null ? NETWORK : transport;
    }
}
