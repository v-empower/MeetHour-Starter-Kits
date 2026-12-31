// How the kit API client reaches the server: HttpTransport (HttpURLConnection) in the app, a fake in the tests.
package io.meethour.starterkit.api;

import java.io.IOException;
import java.util.Map;

public interface Transport {
    /** An HTTP answer: its status and body text. */
    final class Response {
        public final int status;
        public final String body;

        public Response(int status, String body) {
            this.status = status;
            this.body = body == null ? "" : body;
        }
    }

    /**
     * Sends one request. Throws java.net.SocketTimeoutException when the server does not answer in time, any other
     * IOException when it cannot be reached.
     */
    Response send(String method, String url, Map<String, String> headers, String body, int timeoutMs) throws IOException;
}
