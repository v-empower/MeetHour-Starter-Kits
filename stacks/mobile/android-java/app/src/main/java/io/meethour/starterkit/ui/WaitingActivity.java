// Waiting room: shows the booking, checks the guest in, and opens the meeting by itself when the host admits them (use
// cases with admit), or offers the Join button (the rest). Paid bookings that are not paid yet go to the payment step.
// Asks the kit server every 4 seconds while it is on screen.
package io.meethour.starterkit.ui;

import android.widget.Button;
import android.widget.LinearLayout;

import io.meethour.starterkit.api.KitApiError;
import io.meethour.starterkit.api.Models.BookingView;
import io.meethour.starterkit.kit.Screens;

public class WaitingActivity extends KitActivity {
    private String id;
    private String token;
    private BookingView data;
    private Exception error;
    private String actionError = "";
    private boolean busy;
    private boolean opened;
    private LinearLayout box;

    @Override
    protected String title() {
        String w = kit.useCase.text("waiting", "title");
        return w.isEmpty() ? kit.useCase.cta() : kit.fill().f(w);
    }

    @Override
    protected void render() {
        id = extra("id");
        token = extra("t");
        if (token == null && id != null) token = app.store.bookingToken(id);
        box = ui.column(16);
        content.addView(box, Ui.matchWrap());
        show();
        if (token != null) poll(this::refresh, 4000);
    }

    private void refresh() {
        call(() -> app.api().booking(id, token), d -> {
            data = d;
            error = null;
            // Admitted (and paid): straight in. Already joined once (back from the meeting): the button instead.
            if (Screens.waiting(kit.useCase, d.booking, d.session, app.payments(), app.mode).autoOpen) openMeeting();
            show();
        }, e -> {
            error = e;
            if (e instanceof KitApiError && ((KitApiError) e).status == 404) app.store.forgetBooking(id);
            show();
        });
    }

    private void openMeeting() {
        if (opened) return;
        opened = true;
        stopPolling();
        replace(VisitActivity.class, "id", id, "t", token);
    }

    private void checkin() {
        actionError = "";
        busy = true;
        show();
        call(() -> app.api().checkin(id, token), b -> {
            busy = false;
            refresh();
        }, e -> {
            busy = false;
            actionError = KitApiError.messageOf(e);
            show();
        });
    }

    private void show() {
        box.removeAllViews();
        if (token == null) {
            LinearLayout c = ui.card();
            c.addView(ui.h2("This " + kit.useCase.noun + " is not on this device"));
            c.addView(ui.muted("Book again, or open the " + kit.useCase.noun + " on the device you booked it with."));
            c.addView(ui.button("Back to home", "ghost", v -> home()), Ui.matchWrap());
            box.addView(c, Ui.matchWrap());
            return;
        }
        if (error != null && data == null) {
            if (error instanceof KitApiError && ((KitApiError) error).status == 404) {
                LinearLayout c = ui.card();
                c.addView(ui.h2("This booking was not found"));
                c.addView(ui.muted("It may have been removed on the kit server. You can book again."));
                c.addView(ui.button("Back to home", "ghost", v -> home()), Ui.matchWrap());
                box.addView(c, Ui.matchWrap());
            } else {
                box.addView(Problems.load(this, error, this::refresh), Ui.matchWrap());
            }
            return;
        }
        if (data == null) {
            box.addView(ui.loading("Loading…"));
            return;
        }
        Screens.WaitingModel m = Screens.waiting(kit.useCase, data.booking, data.session, app.payments(), app.mode);
        if (error instanceof KitApiError && ((KitApiError) error).isUnreachable()) {
            box.addView(ui.alert("The kit server stopped answering. Still trying…", "error"), Ui.matchWrap());
        }
        LinearLayout main = ui.card();
        main.setAccessibilityLiveRegion(android.view.View.ACCESSIBILITY_LIVE_REGION_POLITE);
        main.addView(ui.h1(m.title));
        if (m.pulse) main.addView(ui.pulse());
        main.addView(ui.muted(m.text));
        if (m.live) main.addView(ui.badge("Live now", "live"), Ui.wrap());
        if (m.badge != null) main.addView(ui.badge(m.badge, "wait"), Ui.wrap());
        if (m.button != null) {
            Button b = ui.button(m.button, v -> {
                if (m.action == Screens.WaitingAction.PAY) go(PayActivity.class, "id", id, "t", token);
                else if (m.action == Screens.WaitingAction.CHECKIN) checkin();
                else openMeeting();
            });
            b.setTag("action");
            if (m.action == Screens.WaitingAction.CHECKIN) Ui.busy(b, busy, m.button);
            main.addView(b, Ui.matchWrap());
        }
        if (m.testNotice != null) main.addView(ui.small(m.testNotice));
        if (m.demoNote != null) {
            LinearLayout note = ui.alert(m.demoNote, "info");
            note.setTag("demoNote");
            main.addView(note, Ui.matchWrap());
        }
        if (!actionError.isEmpty()) main.addView(ui.alert(actionError, "error"), Ui.matchWrap());
        box.addView(main, Ui.matchWrap());

        LinearLayout details = ui.card();
        details.addView(ui.h2(data.session.title));
        details.addView(ui.keyValue(m.rows), Ui.matchWrap());
        for (String tip : m.tips) details.addView(ui.text("•  " + tip, 15, t.text, false));
        details.addView(ui.small("This " + kit.useCase.noun + " is saved on this device: open it again from the home screen."));
        box.addView(details, Ui.matchWrap());
    }
}
