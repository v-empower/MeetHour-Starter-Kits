package io.meethour.starterkit.web;

import jakarta.servlet.http.HttpServletRequest;

import io.meethour.starterkit.kit.Kit;

/** Small request helpers for the controllers. */
final class Requests {

    private Requests() {}

    /** KIT_PUBLIC_URL, or the address the request came in on (phones and emulators reach the kit by their own address). */
    static String origin(Kit kit, HttpServletRequest request) {
        String publicUrl = kit.publicUrl();
        if (!publicUrl.isEmpty()) {
            return publicUrl;
        }
        String scheme = request.getScheme();
        int port = request.getServerPort();
        boolean defaultPort = (scheme.equals("http") && port == 80) || (scheme.equals("https") && port == 443) || port <= 0;
        return scheme + "://" + request.getServerName() + (defaultPort ? "" : ":" + port);
    }
}
