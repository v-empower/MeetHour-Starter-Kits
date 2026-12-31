// The real transport (api/HttpTransport.java, HttpURLConnection) against a small local HTTP server: method, headers and
// JSON body go out as the kit API expects, error bodies come back, a silent server times out, a closed port is
// "network".
package io.meethour.starterkit;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import io.meethour.starterkit.api.HttpTransport;
import io.meethour.starterkit.api.KitApi;
import io.meethour.starterkit.api.KitApiError;
import io.meethour.starterkit.api.Models;

import org.junit.After;
import org.junit.Before;
import org.junit.Test;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;

public class HttpTransportTest {
    /** What the server saw last. */
    private final AtomicReference<String> method = new AtomicReference<>();
    private final AtomicReference<String> body = new AtomicReference<>();
    private final AtomicReference<Map<String, String>> headers = new AtomicReference<>();
    private ServerSocket server;
    private Thread thread;
    private String base;

    @Before
    public void start() throws Exception {
        server = new ServerSocket(0, 10, InetAddress.getByName("127.0.0.1"));
        base = "http://127.0.0.1:" + server.getLocalPort();
        thread = new Thread(() -> {
            while (!server.isClosed()) {
                try (Socket s = server.accept()) {
                    handle(s);
                } catch (Exception ignored) {
                    // closed
                }
            }
        });
        thread.setDaemon(true);
        thread.start();
    }

    @After
    public void stop() throws Exception {
        server.close();
    }

    private void handle(Socket s) throws Exception {
        BufferedReader in = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.UTF_8));
        String requestLine = in.readLine();
        if (requestLine == null) return;
        String[] parts = requestLine.split(" ");
        Map<String, String> h = new HashMap<>();
        String line;
        while ((line = in.readLine()) != null && !line.isEmpty()) {
            int colon = line.indexOf(':');
            if (colon > 0) h.put(line.substring(0, colon).trim().toLowerCase(Locale.ROOT), line.substring(colon + 1).trim());
        }
        int length = h.containsKey("content-length") ? Integer.parseInt(h.get("content-length")) : 0;
        char[] buf = new char[length];
        int read = 0;
        while (read < length) {
            int n = in.read(buf, read, length - read);
            if (n < 0) break;
            read += n;
        }
        method.set(parts[0]);
        headers.set(h);
        body.set(new String(buf, 0, read));
        String path = parts[1];
        if (path.equals("/api/kit/bookings/b_1/join")) {
            reply(s, 200, "{\"join\":{\"meetingId\":\"MHR1\",\"jwt\":\"eyJ\",\"domain\":\"meethour.io\"}}");
        } else if (path.equals("/api/kit/host/overview")) {
            reply(s, 401, "{\"error\":\"host_auth\",\"message\":\"Sign in with the host code.\"}");
        } else if (path.equals("/api/kit/sessions")) {
            Thread.sleep(1500);
            reply(s, 200, "{\"sessions\":[]}");
        } else {
            reply(s, 404, "{\"error\":\"not_found\"}");
        }
    }

    private static void reply(Socket s, int status, String text) throws Exception {
        byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
        OutputStream out = s.getOutputStream();
        out.write(("HTTP/1.1 " + status + " X\r\nContent-Type: application/json\r\nContent-Length: " + bytes.length
            + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        out.write(bytes);
        out.flush();
    }

    @Test
    public void postsJsonWithTheGuestToken() throws Exception {
        Models.Join j = new KitApi(base, new HttpTransport()).join("b_1", "secret-token");
        assertEquals("POST", method.get());
        assertEquals("secret-token", headers.get().get("x-booking-token"));
        assertEquals("application/json", headers.get().get("content-type"));
        assertEquals("application/json", headers.get().get("accept"));
        assertEquals("{}", body.get());
        assertEquals("MHR1", j.meetingId);
        assertEquals("eyJ", j.jwt);
    }

    @Test
    public void readsErrorBodies() {
        try {
            new KitApi(base, new HttpTransport()).hostOverview("wrong");
            fail("expected host_auth");
        } catch (KitApiError e) {
            assertEquals("GET", method.get());
            assertEquals("wrong", headers.get().get("x-host-code"));
            assertEquals("host_auth", e.code);
            assertEquals(401, e.status);
            assertEquals("Sign in with the host code.", e.getMessage());
        }
    }

    @Test
    public void timesOut() {
        try {
            new KitApi(base, new HttpTransport(), 300).sessions();
            fail("expected a time-out");
        } catch (KitApiError e) {
            assertEquals("timeout", e.code);
        }
    }

    @Test
    public void closedPortIsNetwork() throws Exception {
        int port;
        try (ServerSocket s = new ServerSocket(0)) {
            port = s.getLocalPort();
        }
        try {
            new KitApi("http://127.0.0.1:" + port, new HttpTransport(), 2000).config();
            fail("expected network");
        } catch (KitApiError e) {
            assertTrue(e.isUnreachable());
            assertEquals("network", e.code);
            assertEquals("http://127.0.0.1:" + port + "/api/kit/config", e.url);
        }
    }
}
