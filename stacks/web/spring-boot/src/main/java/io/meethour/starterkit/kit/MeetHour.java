package io.meethour.starterkit.kit;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.InvalidKeyException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

import go.meethour.io.javasdk.types.LoginType;
import go.meethour.io.javasdk.types.RecordingsList;

import org.springframework.stereotype.Component;

/**
 * Meet Hour API v1.2 client for the kit backend: access token, schedule meeting, join token (getjwt), webinars,
 * contacts, recordings, the demo token, and the webhook signature. API reference: https://portal.meethour.io/docs/api
 *
 * The Meet Hour Java SDK (go.meethour.io.javasdk:meethour_sdk) builds the request bodies it has that match the kit
 * contract (access token, recordings list). Its ApiServices transport is not used: it has a fixed base URL (no
 * MEETHOUR_API_BASE), drops the HTTP status and hides network errors, so every call goes through {@link Http}.
 */
@Component
public class MeetHour {

    private static final String USER_AGENT = "meethour-starter-kit-spring-boot/1.1";

    /** Schedule Meeting options the demo meetings accept. */
    public static final List<String> DEMO_OPTIONS = List.of("ALLOW_GUEST", "ENABLE_LOBBY", "WHITE_BOARD", "LIVEPAD", "ENABLE_BREAKOUT_ROOMS",
            "DISABLE_SCREEN_SHARING_FOR_GUEST", "MUTE_PARTICIPANTS", "ENABLE_EMBEED_MEETING");

    private final Kit kit;
    private final Http http;
    private String token;
    private long tokenExpiresAt;
    private String tokenFor = "";

    public MeetHour(Kit kit, Http http) {
        this.kit = kit;
        this.http = http;
    }

    /** POST to the Meet Hour API (with the account's access token); Meet Hour's own errors become MeetHourError. */
    public Map<String, Object> post(String path, Map<String, Object> body) {
        return post(path, Json.write(body), true);
    }

    private Map<String, Object> post(String path, String body, boolean auth) {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Accept", "application/json");
        headers.put("Content-Type", "application/json");
        headers.put("User-Agent", USER_AGENT);
        if (auth) {
            headers.put("Authorization", "Bearer " + accessToken());
        }
        Http.Response res = send(kit.apiBase() + "/" + path.replaceFirst("^/", ""), headers, body);
        var json = Json.tree(res.body());
        if (json == null || !json.isObject()) {
            throw new MeetHourError("Meet Hour answered HTTP " + res.status() + " without JSON", 502);
        }
        Map<String, Object> map = Json.object(res.body());
        if (!res.ok() || Boolean.FALSE.equals(map.get("success"))) {
            String message = map.get("message") instanceof String s && !s.isEmpty() ? s : "Meet Hour answered HTTP " + res.status();
            throw new MeetHourError(message, res.status() >= 400 ? res.status() : 502, map.get("code"), map);
        }
        return map;
    }

    private Http.Response send(String url, Map<String, String> headers, String body) {
        try {
            return http.send("POST", url, headers, body);
        } catch (IOException e) {
            throw new MeetHourError("Meet Hour could not be reached. Check the internet connection and MEETHOUR_API_BASE.", 503, "unreachable", null);
        }
    }

    /** OAuth password grant with the account in .env; kept until a minute before it expires. */
    public synchronized String accessToken() {
        String key = kit.apiBase() + "|" + kit.clientId() + "|" + kit.username();
        if (token != null && key.equals(tokenFor) && tokenExpiresAt > Times.nowMs() + 60_000) {
            return token;
        }
        // The SDK's LoginType: { client_id, client_secret, grant_type: "password", username, password }.
        String body = new LoginType(kit.clientId(), kit.clientSecret(), "password", kit.username(), kit.password()).prepare();
        Map<String, Object> json = post("oauth/token", body, false);
        if (!(json.get("access_token") instanceof String value) || value.isEmpty()) {
            throw new MeetHourError("No access token in the Meet Hour answer", 502);
        }
        Double expiresIn = Json.number(json.get("expires_in"));
        token = value;
        tokenFor = key;
        tokenExpiresAt = Times.nowMs() + (expiresIn == null || expiresIn <= 0 ? 3600 : expiresIn.longValue()) * 1000;
        return token;
    }

    /** Tests: forget the access token. */
    public synchronized void forgetToken() {
        token = null;
    }

    /** Date parts Meet Hour's schedule API takes, in the kit's time zone. */
    public static Map<String, Object> scheduleParts(long startsAtMs, String timeZone) {
        ZonedDateTime t = Times.local(startsAtMs, timeZone);
        return Json.of("meeting_date", t.format(DateTimeFormatter.ofPattern("dd-MM-uuuu")),
                "meeting_time", t.format(DateTimeFormatter.ofPattern("hh:mm")),
                "meeting_meridiem", t.format(DateTimeFormatter.ofPattern("a", Locale.US)).toUpperCase(Locale.ROOT));
    }

    public record Created(String meetingId, String passcode) {}

    /**
     * Schedule Meeting with no attendees (people join as app users). REST: the SDK's ScheduleMeetingType cannot set
     * the duration and adds a recording storage. ghostOwner: the silent observer use case (Meet Hour Ghost mode).
     */
    public Created scheduleMeeting(String title, long startsAtMs, int durationMin, String passcode, List<String> options, boolean ghostOwner) {
        String tz = kit.timezone();
        Map<String, Object> body = Json.of("meeting_name", title, "agenda", title, "passcode", passcode);
        body.putAll(scheduleParts(startsAtMs, tz));
        body.put("timezone", tz);
        body.put("duration_hr", durationMin / 60);
        body.put("duration_min", durationMin % 60);
        body.put("options", options == null || options.isEmpty() ? List.of("ALLOW_GUEST") : options);
        body.put("is_show_portal", 0);
        body.put("send_calendar_invite", 0);
        if (ghostOwner) {
            body.put("ghost_owner", 1);
        }
        Map<String, Object> data = Json.map(post("api/v1.2/meeting/schedulemeeting", body).get("data"));
        return new Created(Json.str(data.get("meeting_id")), data.get("passcode") != null ? Json.str(data.get("passcode")) : passcode);
    }

    /**
     * Generate JWT for an app user (no Meet Hour contact needed): the kit's own person id, name and e-mail, and the role
     * the kit server decides (moderator for the host, participant for everyone else). The token is requested with the
     * meeting owner's access token, which is what lets Meet Hour make an app user a moderator. Also sends the kit's
     * Conference UI Settings (ui_config) and, when the kit uses its own, Config Settings (config). REST: the SDK's
     * GenerateJwt has no app user fields (only contact_id).
     */
    public String joinToken(String meetingId, String userId, String name, String email, boolean host, Map<String, Object> ui, Map<String, Object> config) {
        Map<String, Object> body = Json.of("meeting_id", meetingId, "app_user_id", userId, "app_user_name", name,
                "app_user_email", email == null ? "" : email, "is_host", host ? 1 : 0, "role", host ? "moderator" : "participant");
        if (ui != null) {
            body.put("ui_config", ui);
        }
        if (config != null) {
            body.put("config", config);
        }
        return Json.str(post("api/v1.2/getjwt", body).get("jwt"));
    }

    private static final DateTimeFormatter LOCAL = DateTimeFormatter.ofPattern("uuuu-MM-dd HH:mm");

    /** REST: the SDK has no webinar calls. */
    public Created scheduleWebinar(String title, long startsAtMs, int durationMin) {
        String tz = kit.timezone();
        Map<String, Object> json = post("api/v1.2/webinar/schedule", Json.of("title", title, "topic", title,
                "startAt", Times.local(startsAtMs, tz).format(LOCAL), "endAt", Times.local(startsAtMs + durationMin * 60_000L, tz).format(LOCAL), "timezone", tz));
        Object room = json.get("room") != null ? json.get("room") : Json.map(json.get("meeting")).get("meeting_id");
        return new Created(Json.str(room), "");
    }

    public void addRegistrant(String meetingId, String name, String email) {
        String[] parts = name.split(" ", -1);
        String last = String.join(" ", java.util.Arrays.copyOfRange(parts, 1, parts.length));
        post("api/v1.2/webinar/registrants/create", Json.of("meeting_id", meetingId, "first_name", parts[0], "last_name", last, "email", email));
    }

    public String webinarToken(String meetingId, boolean host, String name, String email, String userId) {
        Map<String, Object> body = Json.of("room", meetingId, "role", host ? "moderator" : "visitor", "name", name);
        if (email != null) {
            body.put("email", email);
        }
        body.put("user_id", userId);
        return Json.str(post("api/v1.2/webinar/token", body).get("jwt"));
    }

    /** REST: the SDK's ContactsType ignores its limit and page. */
    public List<Map<String, Object>> contacts() {
        Map<String, Object> json = post("api/v1.2/customer/contacts", Json.of("limit", 50, "page", 1));
        List<Map<String, Object>> out = new ArrayList<>();
        for (Object item : Json.list(json.get("contacts"))) {
            if (!(item instanceof Map<?, ?>)) {
                continue;
            }
            Map<String, Object> c = Json.map(item);
            List<String> name = new ArrayList<>();
            for (Object part : new Object[] {c.get("first_name"), c.get("last_name")}) {
                if (Json.truthy(part)) {
                    name.add(Json.str(part));
                }
            }
            out.add(Json.of("id", Json.str(c.get("id")), "name", String.join(" ", name), "email", Json.str(c.get("email"))));
        }
        return out;
    }

    public List<Map<String, Object>> recordings() {
        // The SDK's RecordingsList: { limit: 20, page: 1 }.
        Map<String, Object> json = post("api/v1.2/customer/videorecordinglist", new RecordingsList(null, 20, 1).prepare(), true);
        List<Map<String, Object>> out = new ArrayList<>();
        json.forEach((key, list) -> {
            if (!key.endsWith("recordings") || !(list instanceof List<?>)) {
                return;
            }
            for (Object item : Json.list(list)) {
                if (item instanceof Map<?, ?>) {
                    Map<String, Object> r = Json.map(item);
                    Object name = r.get("recording_name") != null ? r.get("recording_name") : r.get("name") != null ? r.get("name") : "Recording";
                    out.add(Json.of("name", Json.str(name), "date", Json.str(r.get("recording_date")), "duration", Json.str(r.get("duration")),
                            "meetingId", Json.str(r.get("meeting_id"))));
                }
            }
        });
        return out;
    }

    public record DemoToken(String meetingId, String passcode, String jwt, String domain, String apiKey, String expiresAt, String startsAt) {}

    /** Demo mode: a token for a short test meeting from the Meet Hour portal (no keys needed). REST: not in the SDK. */
    public DemoToken demoToken(String role, String name, String meetingId, boolean lobby, List<String> options, Map<String, Object> ui, Map<String, Object> config) {
        Map<String, Object> body = Json.of("role", role, "name", name);
        if (meetingId != null) {
            body.put("meeting_id", meetingId);
        }
        body.put("lobby", lobby);
        if (ui != null) {
            body.put("ui_config", ui);
        }
        if (config != null) {
            body.put("config", config);
        }
        body.put("options", (options == null ? List.<String>of() : options).stream().filter(DEMO_OPTIONS::contains).toList());
        Http.Response res = send(kit.demoUrl(), Map.of("Accept", "application/json", "Content-Type", "application/json", "User-Agent", USER_AGENT), Json.write(body));
        var tree = Json.tree(res.body());
        Map<String, Object> json = tree != null && tree.isObject() ? Json.object(res.body()) : null;
        if (!res.ok() || json == null || !Json.truthy(json.get("success"))) {
            Object reason = json != null && json.get("reason") != null ? json.get("reason") : res.status() == 404 && json == null ? "unavailable" : "failed";
            // The portal's own reason text when it gives one (demo off, meeting ended); otherwise a plain sentence, not "Not Found.".
            String message = json != null && json.get("reason") != null && json.get("message") instanceof String s && !s.isEmpty()
                    ? s : "Demo meetings are not available right now.";
            throw new MeetHourError(message, res.status() == 404 && "unknown_meeting".equals(reason) ? 404 : 503, reason, json);
        }
        return new DemoToken(Json.str(json.get("meeting_id")), Json.str(json.get("passcode")), Json.str(json.get("jwt")), Json.str(json.get("domain")),
                json.get("api_key") == null ? null : Json.str(json.get("api_key")), Json.str(json.get("expires_at")),
                json.get("starts_at") == null ? null : Json.str(json.get("starts_at")));
    }

    /** Webhook signature: lowercase hex HMAC-SHA256 of the raw body with the signing secret. */
    public static String sign(byte[] rawBody, String secret) {
        return HexFormat.of().formatHex(hmac(secret, rawBody));
    }

    public static String sign(String rawBody, String secret) {
        return sign(rawBody.getBytes(StandardCharsets.UTF_8), secret);
    }

    static byte[] hmac(String secret, byte[] data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            byte[] key = secret.getBytes(StandardCharsets.UTF_8);
            // An empty key is the same as a block of zero bytes in HMAC (Java's key class refuses empty keys).
            mac.init(new SecretKeySpec(key.length == 0 ? new byte[64] : key, "HmacSHA256"));
            return mac.doFinal(data);
        } catch (NoSuchAlgorithmException | InvalidKeyException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Compared in constant time; no secret or no signature never matches. */
    public static boolean verifySignature(byte[] rawBody, String signature, String secret) {
        if (signature == null || signature.isBlank() || secret == null || secret.isEmpty()) {
            return false;
        }
        byte[] expected = sign(rawBody, secret).getBytes(StandardCharsets.UTF_8);
        byte[] given = signature.trim().toLowerCase(Locale.ROOT).getBytes(StandardCharsets.UTF_8);
        return MessageDigest.isEqual(expected, given);
    }
}
