// The meeting opened last: joined, or ended (with the SDK's error text when it could not connect). The screen that opened
// it reads this when it comes back to the front.
package io.meethour.starterkit.meeting;

public final class MeetingState {
    private MeetingState() {}

    private static long launchId;
    private static boolean joined;
    private static boolean ended;
    private static String error;

    static synchronized long start() {
        launchId = System.nanoTime();
        joined = false;
        ended = false;
        error = null;
        return launchId;
    }

    static synchronized void joined() {
        joined = true;
    }

    static synchronized void ended(String err) {
        ended = true;
        if (err != null && !err.isEmpty() && !"null".equals(err)) error = err;
    }

    public static synchronized boolean isEnded(long id) {
        return id == launchId && ended;
    }

    public static synchronized boolean isJoined(long id) {
        return id == launchId && joined;
    }

    public static synchronized String error(long id) {
        return id == launchId ? error : null;
    }
}
