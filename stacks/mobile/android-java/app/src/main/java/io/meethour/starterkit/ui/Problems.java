// Why something could not load, and what to do about it: the kit server is not reachable, demo meetings are switched
// off, the Meet Hour plan lacks a feature (plan_required), the booking is not paid (payment_required), it is too early to
// join, the meeting could not open. The same panels as the React Native app's components/problems.tsx.
package io.meethour.starterkit.ui;

import android.view.View;
import android.widget.LinearLayout;

import io.meethour.starterkit.api.KitApiError;
import io.meethour.starterkit.kit.Features;
import io.meethour.starterkit.kit.Fill;

final class Problems {
    private Problems() {}

    private static LinearLayout panel(KitActivity a, String title) {
        LinearLayout card = a.ui.card();
        card.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        card.addView(a.ui.h2(title));
        return card;
    }

    /** The kit server did not answer: shows the URL the app tried and how to point it elsewhere. */
    static LinearLayout unreachable(KitActivity a, KitApiError error, Runnable retry) {
        LinearLayout p = panel(a, "Can't reach the kit server");
        p.addView(a.ui.muted("The app tried:"));
        p.addView(a.ui.mono(error != null && error.url != null && !error.url.isEmpty() ? error.url : a.app.apiBase()));
        p.addView(a.ui.muted("Start the kit's web app (it serves the kit API), then try again. On a phone, set the kit server's "
            + "address in Settings (or \"apiUrl\" in mobile/kit.config.json) to your computer's address and the web app's port, "
            + "for example http://192.168.1.20:3000."));
        if ("bundled".equals(a.app.source)) {
            p.addView(a.ui.small("Until it answers, the app shows the theme and texts packaged in it; the kit server's own (.env) win once it is reachable."));
        }
        if (retry != null) p.addView(a.ui.button("Try again", v -> retry.run()), Ui.matchWrap());
        p.addView(a.ui.button("Settings", "ghost", v -> a.go(SettingsActivity.class)), Ui.matchWrap());
        return p;
    }

    /** 503 demo_unavailable: the kit runs in demo mode and Meet Hour's demo meetings are switched off. */
    static LinearLayout demoUnavailable(KitActivity a, String message, boolean host) {
        LinearLayout p = panel(a, "Demo meetings are not available right now");
        if (message != null && !message.isEmpty()) p.addView(a.ui.muted(message));
        p.addView(a.ui.body("Use your own Meet Hour account: put your Client ID, Client Secret, e-mail and password in the kit "
            + "server's .env (Meet Hour dashboard › Developers) and restart it. Everything else in this kit works the same."));
        p.addView(back(a, host), Ui.matchWrap());
        return p;
    }

    /** 402 plan_required (live mode): the kit's Meet Hour account needs another plan for this use case. */
    static LinearLayout planRequired(KitActivity a, KitApiError error, boolean host) {
        String name = KitApiError.planName(error.body.opt("plan"));
        LinearLayout p = panel(a, name.isEmpty() ? "Needs another Meet Hour plan" : "Needs the Meet Hour " + name + " plan");
        p.addView(a.ui.body(error.planRequiredMessage()));
        p.addView(a.ui.muted("The kit's Meet Hour account does not have this feature. Upgrade the account (Meet Hour dashboard › "
            + "Plans), or try the kit in demo mode, which works without any plan."));
        p.addView(back(a, host), Ui.matchWrap());
        return p;
    }

    /** 402 payment_required: the booking must be paid first. */
    static LinearLayout paymentRequired(KitActivity a, KitApiError error, Runnable pay) {
        String required = Features.payCopy(a.kit.useCase).get("required");
        LinearLayout p = panel(a, required);
        if (error.getMessage() != null && !error.getMessage().equals(required)) p.addView(a.ui.muted(error.getMessage()));
        if (pay != null) p.addView(a.ui.button(Features.payCopy(a.kit.useCase).get("title"), v -> pay.run()), Ui.matchWrap());
        p.addView(back(a, false), Ui.matchWrap());
        return p;
    }

    /** Any error from joining a meeting, with the right panel for it. */
    static LinearLayout join(KitActivity a, KitApiError error, Runnable retry, boolean host, Runnable pay) {
        if (error.isUnreachable()) return unreachable(a, error, retry);
        if (error.isDemoUnavailable()) return demoUnavailable(a, error.getMessage(), host);
        if (error.isPlanRequired()) return planRequired(a, error, host);
        if (error.isPaymentRequired()) return paymentRequired(a, error, pay);
        boolean early = "too_early".equals(error.code);
        LinearLayout p = panel(a, early ? "It is a little early" : "ended".equals(error.code) ? "This has ended" : "The meeting could not open");
        p.addView(a.ui.muted(error.getMessage()));
        String clock = early ? Fill.formatClock(error.startsAt()) : "";
        if (!clock.isEmpty()) p.addView(a.ui.body("Come back a few minutes before " + clock + "."));
        if (retry != null) p.addView(a.ui.button("Try again", v -> retry.run()), Ui.matchWrap());
        p.addView(back(a, host), Ui.matchWrap());
        return p;
    }

    /** A load error on a regular screen: the unreachable panel for network failures, the message otherwise. */
    static LinearLayout load(KitActivity a, Exception error, Runnable retry) {
        if (error instanceof KitApiError) {
            KitApiError e = (KitApiError) error;
            if (e.isUnreachable()) return unreachable(a, e, retry);
            if (e.isPlanRequired()) return planRequired(a, e, false);
        }
        LinearLayout p = panel(a, "Something went wrong");
        p.addView(a.ui.muted(KitApiError.messageOf(error)));
        if (retry != null) p.addView(a.ui.button("Try again", v -> retry.run()), Ui.matchWrap());
        return p;
    }

    private static View back(KitActivity a, boolean host) {
        return a.ui.button(host ? "Back to the dashboard" : "Back to home", "ghost", v -> {
            if (host) a.hostDashboard();
            else a.home();
        });
    }
}
