// The HTTP layer under the kit API client: plain HttpURLConnection (no extra library). Tests swap in a fake.
package io.meethour.starterkit.api

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

data class HttpRequest(val method: String, val url: String, val headers: Map<String, String>, val body: String?, val timeoutMs: Int)

data class HttpResponse(val status: Int, val body: String)

fun interface HttpTransport {
    /** Sends the request; throws IOException (SocketTimeoutException for a timeout) when there is no answer. */
    @Throws(IOException::class)
    fun send(request: HttpRequest): HttpResponse
}

class UrlConnectionTransport : HttpTransport {
    override fun send(request: HttpRequest): HttpResponse {
        val conn = URL(request.url).openConnection() as HttpURLConnection
        try {
            conn.requestMethod = request.method
            conn.connectTimeout = request.timeoutMs
            conn.readTimeout = request.timeoutMs
            conn.useCaches = false
            conn.instanceFollowRedirects = true
            request.headers.forEach { (k, v) -> conn.setRequestProperty(k, v) }
            if (request.body != null) {
                conn.doOutput = true
                conn.outputStream.use { it.write(request.body.toByteArray(Charsets.UTF_8)) }
            }
            val status = conn.responseCode
            val stream = if (status >= 400) conn.errorStream else conn.inputStream
            val text = stream?.use { it.readBytes().toString(Charsets.UTF_8) } ?: ""
            return HttpResponse(status, text)
        } finally {
            conn.disconnect()
        }
    }
}
