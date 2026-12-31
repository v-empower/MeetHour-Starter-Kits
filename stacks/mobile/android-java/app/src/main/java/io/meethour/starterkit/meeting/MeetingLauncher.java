// Opens a meeting with the Meet Hour Android SDK (go.meethour.io.react:meet-hour-sdk): KitMeetingActivity, the SDK's
// own full-screen MeetHourActivity with the kit's bar on top, given the options from the kit API's join answer
// (kit/Conference.java). Only flags the SDK acts on are passed; no setInterfaceConfigOverride (no published SDK has it).
package io.meethour.starterkit.meeting;

import android.app.Activity;
import android.content.Intent;

import go.meethour.io.MeetHourSDK.android.MeetHourConferenceOptions;
import go.meethour.io.MeetHourSDK.android.MeetHourUserInfo;
import io.meethour.starterkit.kit.Conference;

import java.net.MalformedURLException;
import java.net.URL;
import java.util.Map;

public final class MeetingLauncher {
    private MeetingLauncher() {}

    // How MeetHourActivity.launch() hands the options over (the same action and extra, for the kit's subclass).
    static final String ACTION_CONFERENCE = "go.meethour.io.CONFERENCE";
    static final String EXTRA_OPTIONS = "MeetHourConferenceOptions";

    /** What the kit's bar over the meeting shows. */
    public static final class Bar {
        public final String title;
        public final String leave;
        /** One line under the title for the whole meeting (the observer's "visible to others"), or null. */
        public final String notice;
        /** The shop button's label (live shopping, fundraising), or null. */
        public final String shop;
        /** "Demo meeting · ends 10:42", or null. */
        public final String sub;

        public Bar(String title, String leave, String notice, String shop, String sub) {
            this.title = title;
            this.leave = leave;
            this.notice = notice;
            this.shop = shop;
            this.sub = sub;
        }
    }

    /** The SDK's options: server https://<domain>, room = meetingId, token = jwt, passcode, name, feature flags. */
    public static MeetHourConferenceOptions sdkOptions(Conference.MeetHourOptions o) {
        MeetHourUserInfo user = new MeetHourUserInfo();
        user.setDisplayName(o.displayName);
        if (o.email != null) user.setEmail(o.email);
        URL server;
        try {
            server = new URL(o.serverUrl);
        } catch (MalformedURLException e) {
            throw new IllegalArgumentException("The join answer has a bad meeting domain: " + o.serverUrl, e);
        }
        MeetHourConferenceOptions.Builder b = new MeetHourConferenceOptions.Builder()
            .setServerURL(server)
            .setRoom(o.room)
            .setUserInfo(user)
            .setPrejoinPageEnabled(o.prejoinPageEnabled)
            .setDisableInviteFunctions(o.disableInviteFunctions)
            .setWelcomePageEnabled(false);
        if (!o.token.isEmpty()) b.setToken(o.token);
        if (!o.pcode.isEmpty()) b.setPcode(o.pcode);
        if (o.subject != null) b.setSubject(o.subject);
        if (o.audioMuted != null) b.setAudioMuted(o.audioMuted);
        if (o.videoMuted != null) b.setVideoMuted(o.videoMuted);
        for (Map.Entry<String, Boolean> flag : o.featureFlags.entrySet()) b.setFeatureFlag(flag.getKey(), flag.getValue());
        return b.build();
    }

    /** Opens the meeting; returns the id MeetingState carries for it. */
    public static long launch(Activity from, Conference.MeetHourOptions options, Bar bar) {
        long id = MeetingState.start();
        Intent i = new Intent(from, KitMeetingActivity.class);
        i.setAction(ACTION_CONFERENCE);
        i.putExtra(EXTRA_OPTIONS, sdkOptions(options));
        i.putExtra(KitMeetingActivity.EXTRA_TITLE, bar.title);
        i.putExtra(KitMeetingActivity.EXTRA_LEAVE, bar.leave);
        i.putExtra(KitMeetingActivity.EXTRA_NOTICE, bar.notice);
        i.putExtra(KitMeetingActivity.EXTRA_SHOP, bar.shop);
        i.putExtra(KitMeetingActivity.EXTRA_SUB, bar.sub);
        from.startActivity(i);
        return id;
    }

    /** Brings the open meeting back to the front. */
    public static void resume(Activity from) {
        Intent i = new Intent(from, KitMeetingActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        from.startActivity(i);
    }
}
