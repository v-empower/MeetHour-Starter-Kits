// Payment step (paid bookings: paid sessions, marketplace): what the booking costs and a Pay button. Test payments (no
// STRIPE_SECRET_KEY on the kit server) are marked paid at once and say so; with Stripe the app opens Checkout in the
// system browser and asks for the booking again (GET /bookings/{id}) when it comes back to the front. Once paid, on to
// the waiting room, where the person joins.
package io.meethour.starterkit.ui;

import android.content.Intent;
import android.net.Uri;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import io.meethour.starterkit.api.KitApiError;
import io.meethour.starterkit.api.Models.BookingView;
import io.meethour.starterkit.api.Models.PayAnswer;
import io.meethour.starterkit.kit.Features;
import io.meethour.starterkit.kit.Fill;
import io.meethour.starterkit.kit.Screens;

import java.util.ArrayList;
import java.util.List;

public class PayActivity extends KitActivity {
    private String id;
    private String token;
    private BookingView data;
    private Exception error;
    private String actionError = "";
    private String note = "";
    private boolean busy;
    /** Stripe Checkout is open in the browser: ask for the booking again when the app is back in front. */
    private boolean away;
    private LinearLayout box;

    @Override
    protected String title() {
        return Features.payCopy(kit.useCase).get("title");
    }

    @Override
    protected void render() {
        id = extra("id");
        token = extra("t");
        if (token == null && id != null) token = app.store.bookingToken(id);
        box = ui.column(16);
        content.addView(box, Ui.matchWrap());
        show();
        if (token != null) refresh();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (away) refresh();
    }

    private void refresh() {
        call(() -> app.api().booking(id, token), d -> {
            data = d;
            error = null;
            if (Features.isPaid(d.booking.paymentStatus)) {
                away = false;
                note = "";
            }
            show();
        }, e -> {
            error = e;
            show();
        });
    }

    private void pay() {
        actionError = "";
        note = "";
        busy = true;
        show();
        call(() -> app.api().pay(id, token, null), this::paid, e -> {
            busy = false;
            actionError = KitApiError.messageOf(e);
            show();
            // Nothing to pay after all (paid elsewhere, or the kit stopped taking payments): show the fresh booking.
            if (e instanceof KitApiError && "no_payment".equals(((KitApiError) e).code)) refresh();
        });
    }

    private void paid(PayAnswer r) {
        busy = false;
        if (data != null) data = new BookingView(r.booking, data.session);
        Features.Outcome out = Features.payOutcome(r.booking.paymentStatus, r.checkoutUrl);
        if (out.kind == Features.OutcomeKind.CHECKOUT) {
            Screens.PayModel copy = Screens.pay(kit.useCase, r.booking, app.payments(), app.mode);
            note = copy.back;
            away = true;
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(out.url)));
        }
        show();
    }

    private void show() {
        box.removeAllViews();
        if (token == null) {
            LinearLayout c = ui.card();
            c.addView(ui.h2("This " + kit.useCase.noun + " is not on this device"));
            c.addView(ui.muted("Open it on the device you booked it with, or book again."));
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
        Screens.PayModel m = Screens.pay(kit.useCase, data.booking, app.payments(), app.mode);
        LinearLayout main = ui.card();
        main.setAccessibilityLiveRegion(android.view.View.ACCESSIBILITY_LIVE_REGION_POLITE);
        main.addView(ui.h2(data.session.title));
        main.addView(ui.muted(Fill.formatTime(data.session.startsAt) + " · " + data.session.durationMin + " min"));
        FlowLayout price = ui.flow(12);
        if (m.amount != null) {
            TextView amount = ui.text(m.amount, 30, t.text, true);
            amount.setContentDescription((m.label != null ? m.label + ": " : "") + m.amount);
            price.addView(amount);
        }
        if (m.label != null) price.addView(ui.muted(m.label));
        TextView status = ui.badge(m.status, m.paid ? "live" : "wait");
        status.setTag("payStatus");
        price.addView(status);
        main.addView(price, Ui.matchWrap());
        if (m.paid) {
            Button go = ui.button("Continue  →", v -> toTop(WaitingActivity.class, "id", id, "t", token));
            go.setTag("continue");
            main.addView(go, Ui.matchWrap());
        } else {
            main.addView(ui.muted(m.required));
            Button pay = ui.button(m.button, v -> pay());
            pay.setTag("pay");
            Ui.busy(pay, busy, m.button);
            main.addView(pay, Ui.matchWrap());
        }
        if (m.testNotice != null) main.addView(ui.alert(m.testNotice, "info"), Ui.matchWrap());
        if (!note.isEmpty()) main.addView(ui.alert(note, "info"), Ui.matchWrap());
        if (!m.paid && away) main.addView(ui.smallButton("Refresh", "ghost", v -> refresh()), Ui.wrap());
        if (!actionError.isEmpty()) main.addView(ui.alert(actionError, "error"), Ui.matchWrap());
        box.addView(main, Ui.matchWrap());

        LinearLayout details = ui.card();
        List<String[]> rows = new ArrayList<>();
        rows.add(new String[] {"Name", data.booking.name});
        if (!data.booking.email.isEmpty()) rows.add(new String[] {"E-mail", data.booking.email});
        details.addView(ui.keyValue(rows), Ui.matchWrap());
        details.addView(ui.small("Your place is held while you pay. This " + kit.useCase.noun + " is saved on this device."));
        if (m.demoNote != null) details.addView(ui.small(m.demoNote));
        box.addView(details, Ui.matchWrap());
    }
}
