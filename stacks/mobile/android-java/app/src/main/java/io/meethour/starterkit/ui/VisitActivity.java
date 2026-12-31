// The guest's meeting: asks the kit API for a join token (POST /bookings/{id}/join) and opens it with the Meet Hour SDK.
// Not admitted yet: back to the waiting room; not paid yet (402): the payment step. Leaving: the ended screen. Use cases
// that sell (live shopping, fundraising) get a Shop button in the meeting bar.
package io.meethour.starterkit.ui;

import android.widget.LinearLayout;

import io.meethour.starterkit.api.KitApiError;
import io.meethour.starterkit.api.Models.Join;
import io.meethour.starterkit.kit.Conference;
import io.meethour.starterkit.kit.Screens;
import io.meethour.starterkit.meeting.MeetingLauncher;
import io.meethour.starterkit.meeting.MeetingState;

import java.text.DateFormat;
import java.util.Date;
import java.util.Locale;

public class VisitActivity extends KitActivity {
    private String id;
    private String token;
    private Join join;
    private KitApiError problem;
    private long launchId = -1;
    private LinearLayout box;

    @Override
    protected String title() {
        return Screens.visit(kit.useCase, app.payments()).title;
    }

    @Override
    protected void render() {
        id = extra("id");
        token = extra("t");
        if (token == null && id != null) token = app.store.bookingToken(id);
        box = ui.column(16);
        content.addView(box, Ui.matchWrap());
        show();
        if (join == null && problem == null) load();
    }

    @Override
    protected void onResume() {
        super.onResume();
        // Back from the meeting: the ended screen.
        if (launchId >= 0 && MeetingState.isEnded(launchId)) {
            replace(EndedActivity.class, "who", "guest", "id", id, "t", token);
        }
    }

    private void load() {
        problem = null;
        show();
        call(() -> app.api().join(id, token), j -> {
            join = j;
            open();
        }, e -> {
            KitApiError err = e instanceof KitApiError ? (KitApiError) e : new KitApiError(String.valueOf(e.getMessage()), "unknown", 0, "", null);
            if ("not_admitted".equals(err.code)) {
                toTop(WaitingActivity.class, "id", id, "t", token);
            } else if (err.isPaymentRequired()) {
                // Paid bookings: not paid yet, so the payment step.
                replace(PayActivity.class, "id", id, "t", token);
            } else {
                problem = err;
                show();
            }
        });
    }

    private void open() {
        Screens.VisitModel m = Screens.visit(kit.useCase, app.payments());
        Date ends = Conference.demoEndsAt(join);
        String sub = ends == null ? null : "Demo meeting · ends " + DateFormat.getTimeInstance(DateFormat.SHORT, Locale.getDefault()).format(ends);
        try {
            launchId = MeetingLauncher.launch(this, Conference.meetHourOptions(join), new MeetingLauncher.Bar(m.title, m.leave, null, m.shopButton, sub));
        } catch (RuntimeException e) {
            problem = new KitApiError(String.valueOf(e.getMessage()), "sdk", 0, "", null);
        }
        show();
    }

    private void show() {
        box.removeAllViews();
        if (problem != null) {
            box.addView(Problems.join(this, problem, this::load, false, () -> replace(PayActivity.class, "id", id, "t", token)), Ui.matchWrap());
            return;
        }
        if (join == null) {
            box.addView(ui.loading("Getting your " + kit.useCase.noun + " ready…"));
            return;
        }
        // The meeting is open on top of this screen; this shows when it is moved aside (picture in picture).
        Screens.VisitModel m = Screens.visit(kit.useCase, app.payments());
        LinearLayout c = ui.card();
        c.addView(ui.h2(m.title));
        c.addView(ui.muted("Your " + kit.useCase.noun + " is open."));
        c.addView(ui.button("Back to the " + kit.useCase.noun, v -> MeetingLauncher.resume(this)), Ui.matchWrap());
        c.addView(ui.button(m.leave, "ghost", v -> replace(EndedActivity.class, "who", "guest", "id", id, "t", token)), Ui.matchWrap());
        box.addView(c, Ui.matchWrap());
    }
}
