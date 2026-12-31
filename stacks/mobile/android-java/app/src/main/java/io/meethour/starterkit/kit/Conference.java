// From the kit API's `join` answer to the Meet Hour Android SDK's conference options (meeting/MeetingLauncher turns
// these into MeetHourConferenceOptions). The kit server decides how the meeting looks and behaves (Meeting settings on
// the host dashboard). The toolbar comes from the join token itself (ui_config.TOOLBAR_BUTTONS with
// applyMeetingSettings: "true", contract "Mobile rules"); the app passes only the feature flags the SDK acts on, and the
// pre-join choice. No setInterfaceConfigOverride (no published SDK has it).
package io.meethour.starterkit.kit;

import io.meethour.starterkit.api.Models.Join;

import org.json.JSONObject;

import java.util.Arrays;
import java.util.Collections;
import java.util.Date;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public final class Conference {
    private Conference() {}

    /** What the Meet Hour SDK is given for one join. */
    public static final class MeetHourOptions {
        public final String room;
        public final String serverUrl;
        public final String token;
        public final String pcode;
        public final String displayName;
        public final String email;
        public final String subject;
        public final boolean prejoinPageEnabled;
        public final boolean disableInviteFunctions;
        public final Map<String, Boolean> featureFlags;
        /** The silent observer starts with microphone and camera off; null = the SDK's default. */
        public final Boolean audioMuted;
        public final Boolean videoMuted;

        MeetHourOptions(String room, String serverUrl, String token, String pcode, String displayName, String email, String subject,
                        boolean prejoinPageEnabled, boolean disableInviteFunctions, Map<String, Boolean> featureFlags,
                        Boolean audioMuted, Boolean videoMuted) {
            this.room = room; this.serverUrl = serverUrl; this.token = token; this.pcode = pcode; this.displayName = displayName;
            this.email = email; this.subject = subject; this.prejoinPageEnabled = prejoinPageEnabled;
            this.disableInviteFunctions = disableInviteFunctions;
            this.featureFlags = Collections.unmodifiableMap(featureFlags);
            this.audioMuted = audioMuted; this.videoMuted = videoMuted;
        }
    }

    /** Off for the silent observer whatever the server sends; its read-only buttons come from the token's toolbar. */
    public static final List<String> OBSERVER_OFF = Collections.unmodifiableList(Arrays.asList(
        "invite.enabled", "recording.enabled", "live-streaming.enabled"));

    /** The feature flags the kit API sends and the mobile SDKs act on (contract/kit-api.md › Mobile rules). */
    public static final List<String> KNOWN_FLAGS = Collections.unmodifiableList(Arrays.asList(
        "recording.enabled", "live-streaming.enabled", "tile-view.enabled", "invite.enabled", "video-share.enabled",
        "toolbox.enabled", "prejoinpage.enabled", "welcomepage.enabled"));

    /** Flags the mobile meeting ignores (the token's toolbar decides chat, raise hand and captions): never passed on. */
    public static final List<String> IGNORED_FLAGS = Collections.unmodifiableList(Arrays.asList(
        "chat.enabled", "raise-hand.enabled", "close-captions.enabled"));

    // Toolbar button → feature flag, the same mapping as the kit server (web/lib/conference.ts featureFlags()).
    private static final Map<String, String> FROM_TOOLBAR = new LinkedHashMap<>();

    static {
        FROM_TOOLBAR.put("invite.enabled", "invite");
        FROM_TOOLBAR.put("recording.enabled", "recording");
        FROM_TOOLBAR.put("live-streaming.enabled", "livestreaming");
        FROM_TOOLBAR.put("tile-view.enabled", "tileview");
        FROM_TOOLBAR.put("video-share.enabled", "sharedvideo");
    }

    /** true / "true" / 1 and false / "false" / 0; anything else is not a boolean (null). */
    public static Boolean asBool(Object v) {
        if (v instanceof Boolean) return (Boolean) v;
        if ("true".equals(v)) return true;
        if ("false".equals(v)) return false;
        if (v instanceof Number) {
            double d = ((Number) v).doubleValue();
            if (d == 1) return true;
            if (d == 0) return false;
        }
        return null;
    }

    /** Pre-join page: on unless the kit's Config Settings turn it off. */
    public static boolean prejoinEnabled(Join join) {
        return !Boolean.FALSE.equals(asBool(join.config.opt("prejoinPageEnabled")));
    }

    /**
     * The SDK feature flags: the server's conference.featureFlags (booleans only, without the flags the mobile meeting
     * ignores), filled in from the toolbar when an older kit server sends none. The welcome page is always off (the app
     * is the welcome page) and the pre-join flag always matches prejoinPageEnabled.
     */
    public static Map<String, Boolean> featureFlags(Join join) {
        Map<String, Boolean> out = new LinkedHashMap<>();
        JSONObject fromServer = join.featureFlags;
        for (Iterator<String> it = fromServer.keys(); it.hasNext(); ) {
            String key = it.next();
            Boolean b = asBool(fromServer.opt(key));
            if (b != null && key.matches("(?i)^[a-z0-9.-]+$") && !IGNORED_FLAGS.contains(key)) out.put(key, b);
        }
        List<String> toolbar = join.toolbar;
        if (toolbar != null) {
            for (Map.Entry<String, String> e : FROM_TOOLBAR.entrySet()) {
                if (!out.containsKey(e.getKey())) out.put(e.getKey(), toolbar.contains(e.getValue()));
            }
            if (!out.containsKey("toolbox.enabled")) out.put("toolbox.enabled", !toolbar.isEmpty());
        }
        out.put("prejoinpage.enabled", prejoinEnabled(join));
        out.put("welcomepage.enabled", false);
        return out;
    }

    /** https://<domain>, whatever form the domain comes in ("meethour.io", "https://meethour.io/"). */
    public static String serverUrl(String domain) {
        String d = domain == null || domain.trim().isEmpty() ? "meethour.io" : domain.trim();
        String host = d.replaceAll("(?i)^https?://", "").replaceAll("/+$", "");
        return "https://" + host;
    }

    public static MeetHourOptions meetHourOptions(Join join) {
        return meetHourOptions(join, null, null, "observer".equals(join.role));
    }

    /**
     * The options for a join. The silent observer (join.role "observer", or observer = true) gets the server's flags with
     * invite, recording and live streaming off (its buttons are the token's ghost toolbar), and starts with microphone and
     * camera off.
     */
    public static MeetHourOptions meetHourOptions(Join join, String email, String subject, boolean observer) {
        Map<String, Boolean> flags = featureFlags(join);
        if (observer) for (String flag : OBSERVER_OFF) flags.put(flag, false);
        return new MeetHourOptions(
            join.meetingId,
            serverUrl(join.domain),
            join.jwt,
            join.passcode == null ? "" : join.passcode,
            join.displayName,
            email == null || email.isEmpty() ? null : email,
            subject == null || subject.isEmpty() ? null : subject,
            prejoinEnabled(join),
            // Invite links would point at the meeting itself, outside the kit; only the host's toolbar choice turns them on.
            !Boolean.TRUE.equals(flags.get("invite.enabled")),
            flags,
            observer ? Boolean.TRUE : null,
            observer ? Boolean.TRUE : null);
    }

    /** When a demo meeting ends, or null for live meetings. */
    public static Date demoEndsAt(Join join) {
        if (!join.demo || join.expiresAt == null) return null;
        return Fill.parseIso(join.expiresAt);
    }
}
