// Host dashboard: sign in with the host code (sent as X-Host-Code, kept on this device), see who is waiting and admit
// them, start a session as host (moderator), watch one silently (quality review), add sessions (classes, webinars), see
// orders (use cases that sell) and who has paid (paid bookings), the plan badge (Webinar plan use cases) and, in live
// mode, which sessions are scheduled on Meet Hour. Refreshes every 5 seconds while it is on screen.
package io.meethour.starterkit.ui;

import android.text.InputType;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import io.meethour.starterkit.api.KitApiError;
import io.meethour.starterkit.api.Models.Booking;
import io.meethour.starterkit.api.Models.BookingView;
import io.meethour.starterkit.api.Models.Order;
import io.meethour.starterkit.api.Models.Overview;
import io.meethour.starterkit.api.Models.Upcoming;
import io.meethour.starterkit.kit.Features;
import io.meethour.starterkit.kit.Fill;
import io.meethour.starterkit.kit.Screens;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.Locale;

public class HostActivity extends KitActivity {
    private String code;
    private Overview data;
    private Exception error;
    private String actionError = "";
    private String note = "";
    private String signInError = "";
    private String signInNotice;
    private String typedCode;
    private boolean busy;
    // New session form
    private String newTitle = "";
    private String newDay;
    private int newMinutes = -1;
    private int newDuration = -1;
    private String newSeats;
    private String newError = "";
    private boolean adding;

    private LinearLayout dashboard;
    private LinearLayout form;

    @Override
    protected String title() {
        return kit.fill().f(kit.useCase.text("host", "title"));
    }

    @Override
    protected void render() {
        code = app.store.hostCode();
        headerRight.removeAllViews();
        if (code == null) {
            stopPolling();
            renderSignIn();
            return;
        }
        headerRight.addView(ui.smallButton("Sign out", "ghost", v -> signOut(null)));
        dashboard = ui.column(16);
        content.addView(dashboard, Ui.matchWrap());
        form = ui.column(0);
        content.addView(form, Ui.matchWrap());
        if (kit.useCase.isGroupOrWebinar()) renderForm();
        else form.addView(shareCard(), Ui.matchWrap());
        content.addView(moreCard(), Ui.matchWrap());
        TextView server = ui.text("Signed in on this device. Kit server: " + app.api().baseUrl, 13, t.muted, false);
        content.addView(server);
        renderDashboard();
        poll(this::load, 5000);
    }

    // ---- Sign in ----------------------------------------------------------------------------------------------------

    private void renderSignIn() {
        if (typedCode == null) typedCode = app.hostCodeHint == null ? "" : app.hostCodeHint;
        if ("unreachable".equals(app.server)) content.addView(Problems.unreachable(this, app.serverError, app::refreshServer), Ui.matchWrap());
        LinearLayout c = ui.card();
        c.addView(ui.h1(title()));
        c.addView(ui.muted("Enter the host code (HOST_ACCESS_CODE in the kit server's .env)."
            + (app.hostCodeHint != null ? " In demo mode it is \"" + app.hostCodeHint + "\"." : "")));
        if (signInNotice != null) c.addView(ui.alert(signInNotice, "info"), Ui.matchWrap());
        if (!signInError.isEmpty()) c.addView(ui.alert(signInError, "error"), Ui.matchWrap());
        LinearLayout field = ui.field("Host code", typedCode, InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD, v -> typedCode = v);
        c.addView(field, Ui.matchWrap());
        Button b = ui.button("Sign in", v -> signIn());
        b.setTag("signIn");
        Ui.busy(b, busy, "Sign in");
        c.addView(b, Ui.matchWrap());
        content.addView(c, Ui.matchWrap());
    }

    @Override
    protected void serverChanged() {
        super.serverChanged();
        // Demo mode: the kit server tells the code ("demo"); fill it in when its answer comes after this screen opened.
        if (code == null && app.hostCodeHint != null && (typedCode == null || typedCode.isEmpty())) {
            typedCode = app.hostCodeHint;
            content.removeAllViews();
            render();
        }
    }

    private void signIn() {
        String clean = typedCode == null ? "" : typedCode.trim();
        if (clean.isEmpty()) return;
        signInError = "";
        busy = true;
        content.removeAllViews();
        render();
        call(() -> {
            app.api().hostLogin(clean); // 401 host_auth when wrong
            return clean;
        }, ok -> {
            busy = false;
            signInNotice = null;
            app.store.setHostCode(ok);
            content.removeAllViews();
            render();
        }, e -> {
            busy = false;
            signInError = e instanceof KitApiError && ((KitApiError) e).isHostAuth() ? "That host code is not right." : KitApiError.messageOf(e);
            content.removeAllViews();
            render();
        });
    }

    private void signOut(String notice) {
        app.store.clearHostCode();
        code = null;
        data = null;
        signInNotice = notice;
        content.removeAllViews();
        render();
    }

    // ---- Dashboard --------------------------------------------------------------------------------------------------

    private void load() {
        String c = code;
        if (c == null) return;
        call(() -> app.api().hostOverview(c), o -> {
            data = o;
            error = null;
            renderDashboard();
        }, e -> {
            if (e instanceof KitApiError && ((KitApiError) e).isHostAuth()) {
                stopPolling();
                signOut("The host code changed on the kit server. Please sign in again.");
            } else {
                error = e;
                renderDashboard();
            }
        });
    }

    private void act(io.meethour.starterkit.Async.Call<?> fn, String done) {
        actionError = "";
        note = "";
        call(fn, v -> {
            if (done != null) note = done;
            load();
        }, e -> {
            actionError = KitApiError.messageOf(e);
            renderDashboard();
        });
    }

    private void start(String sessionId) {
        go(HostSessionActivity.class, "id", sessionId);
    }

    private void watch(String sessionId) {
        go(HostSessionActivity.class, "id", sessionId, "observe", "1");
    }

    private Button observeButton(Screens.HostModel m, String sessionId) {
        if (m.observeButton == null) return null;
        Button b = ui.smallButton(m.observeButton, "secondary", v -> watch(sessionId));
        b.setContentDescription(m.observeButton + ": " + m.observeHint);
        b.setTag("observe-" + sessionId);
        return b;
    }

    private void renderDashboard() {
        if (dashboard == null) return;
        dashboard.removeAllViews();
        Screens.HostModel m = Screens.host(kit.useCase, app.payments(), data == null ? null : data.mode);
        if (error != null && data == null) {
            dashboard.addView(Problems.load(this, error, this::load), Ui.matchWrap());
            return;
        }
        if (data == null) {
            dashboard.addView(ui.loading("Loading…"));
            return;
        }
        if (m.planBadge != null) {
            TextView badge = ui.badge(m.planBadge, "wait");
            badge.setTag("planBadge");
            dashboard.addView(badge, Ui.wrap());
        }
        dashboard.addView(ui.muted("demo".equals(data.mode) ? "Demo mode: sample data and 10-minute test meetings." : "Live: meetings on your Meet Hour account."));
        if (m.observeButton != null) dashboard.addView(ui.small(m.observeButton + ": " + m.observeHint));
        if (error instanceof KitApiError && ((KitApiError) error).isUnreachable()) {
            dashboard.addView(ui.alert("The kit server stopped answering. Still trying…", "error"), Ui.matchWrap());
        }
        if (!actionError.isEmpty()) dashboard.addView(ui.alert(actionError, "error"), Ui.matchWrap());
        if (!note.isEmpty()) dashboard.addView(ui.alert(note, "info"), Ui.matchWrap());

        if (m.showWaiting(data.waiting.size())) {
            LinearLayout card = ui.card();
            LinearLayout head = ui.row(10);
            head.addView(ui.h2(m.waitingTitle));
            head.addView(ui.badge(String.valueOf(data.waiting.size()), "wait"));
            card.addView(head);
            if (data.waiting.isEmpty()) card.addView(ui.muted("Nobody is waiting."));
            for (BookingView w : data.waiting) {
                Booking b = w.booking;
                Button admit = ui.smallButton(m.admit, "primary", v -> act(() -> app.api().hostAdmit(code, b.id), b.name + " can join now."));
                admit.setTag("admit-" + b.id);
                card.addView(ui.listRow(b.name, w.session.title + " · " + Fill.formatTime(w.session.startsAt) + (b.notes.isEmpty() ? "" : "\n" + b.notes),
                    admit, ui.smallButton(m.join, "ghost", v -> start(w.session.id)), observeButton(m, w.session.id)), Ui.matchWrap());
            }
            dashboard.addView(card, Ui.matchWrap());
        }

        LinearLayout upcoming = ui.card();
        upcoming.addView(ui.h2(m.upcomingTitle));
        if (data.upcoming.isEmpty()) upcoming.addView(ui.muted(m.empty));
        for (Upcoming u : data.upcoming) {
            List<String> guests = new ArrayList<>();
            for (Booking b : u.bookings) guests.add(m.guestLine(b.name, b.paymentStatus));
            String who = guests.isEmpty() ? "No " + kit.useCase.guestLabel.toLowerCase(Locale.ROOT) + "s yet" : join(guests);
            List<View> right = new ArrayList<>();
            if ("live".equals(u.session.status)) right.add(ui.badge("Live", "live"));
            String scheduled = m.scheduled(u.session.hasMeeting);
            if (scheduled != null) {
                TextView s = ui.badge(scheduled, "neutral");
                s.setTag("scheduled");
                right.add(s);
            }
            Button startButton = ui.smallButton(m.join, "primary", v -> start(u.session.id));
            startButton.setTag("start-" + u.session.id);
            right.add(startButton);
            Button obs = observeButton(m, u.session.id);
            if (obs != null) right.add(obs);
            upcoming.addView(ui.listRow(u.session.title, Fill.formatTime(u.session.startsAt) + " · " + u.session.durationMin + " min · " + who,
                right.toArray(new View[0])), Ui.matchWrap());
        }
        dashboard.addView(upcoming, Ui.matchWrap());

        if (m.orders != null) dashboard.addView(ordersCard(data.orders, m.orders), Ui.matchWrap());
    }

    private static String join(List<String> parts) {
        StringBuilder sb = new StringBuilder();
        for (String p : parts) {
            if (sb.length() > 0) sb.append(", ");
            sb.append(p);
        }
        return sb.toString();
    }

    /** The latest orders (live shopping) or gifts (fundraising). */
    private LinearLayout ordersCard(List<Order> orders, Screens.OrdersCopy copy) {
        LinearLayout card = ui.card();
        card.setTag("orders");
        FlowLayout head = ui.flow(10);
        head.addView(ui.h2(copy.title));
        head.addView(ui.badge(String.valueOf(orders.size()), "neutral"));
        String currency = null;
        int sum = 0;
        for (Order o : orders) {
            if (!"paid".equals(o.status)) continue;
            if (currency == null) currency = o.currency;
            if (o.currency.equals(currency)) sum += o.amount;
        }
        if (currency != null && sum > 0) head.addView(ui.badge(copy.paid + " " + Features.formatMoney(sum, currency), "live"));
        card.addView(head, Ui.matchWrap());
        if (orders.isEmpty()) card.addView(ui.muted(copy.empty));
        for (Order o : orders) {
            boolean paid = "paid".equals(o.status);
            card.addView(ui.listRow(o.productName + (o.quantity > 1 ? " × " + o.quantity : ""),
                o.buyerName + " · " + o.buyerEmail + "\n" + Fill.formatTime(o.createdAt),
                ui.text(Features.formatMoney(o.amount, o.currency), 15, t.muted, true), ui.badge(paid ? copy.paid : copy.unpaid, paid ? "live" : "wait")),
                Ui.matchWrap());
        }
        return card;
    }

    private LinearLayout shareCard() {
        LinearLayout c = ui.card("surface");
        c.addView(ui.h2("Share your booking page"));
        c.addView(ui.muted(kit.useCase.guestLabel + "s book in this app or on the web page (/book). You see them here as soon as they book"
            + (kit.useCase.admit ? " or check in" : "") + "."));
        return c;
    }

    private LinearLayout moreCard() {
        LinearLayout c = ui.card();
        c.addView(ui.h2("More"));
        c.addView(navRow("Contacts", "Your Meet Hour contacts", () -> go(HostListActivity.class, "kind", "contacts")), Ui.matchWrap());
        if (kit.useCase.pages.contains("recordings")) {
            c.addView(navRow("Recordings", "Recorded meetings", () -> go(HostListActivity.class, "kind", "recordings")), Ui.matchWrap());
        }
        c.addView(navRow("Send a test webhook", "Signs a sample event and posts it to the kit's receiver", () ->
            act(() -> app.api().hostWebhookTest(code), "Test webhook sent: it shows on the web dashboard's Webhooks tab.")), Ui.matchWrap());
        c.addView(ui.small("Meeting settings (toolbar, colours, joining and video) are on the web host dashboard (/host)."));
        return c;
    }

    private LinearLayout navRow(String title, String subtitle, Runnable onClick) {
        LinearLayout row = ui.row(12);
        row.setBackground(ui.rounded(t.card, t.border, 12));
        row.setPadding(ui.dp(12), ui.dp(12), ui.dp(12), ui.dp(12));
        LinearLayout texts = ui.column(2);
        texts.addView(ui.text(title, 16, t.text, true));
        texts.addView(ui.small(subtitle));
        row.addView(texts, Ui.fill());
        row.addView(ui.text("›", 24, t.muted, false));
        row.setContentDescription(title);
        row.setOnClickListener(v -> onClick.run());
        return row;
    }

    // ---- New session (classes, webinars) ------------------------------------------------------------------------------

    private LinearLayout newSessionCard() {
        List<Calendar> days = Fill.nextDays(14, Calendar.getInstance());
        int nextHour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY) + 1;
        if (newDay == null) newDay = Fill.ymd(days.get(nextHour >= 21 ? 1 : 0));
        if (newMinutes < 0) newMinutes = Math.min(Math.max(nextHour, 8), 20) * 60;
        if (newDuration < 0) newDuration = kit.useCase.durationMin;
        if (newSeats == null) newSeats = String.valueOf(kit.useCase.capacity);
        LinearLayout card = ui.card();
        card.addView(ui.h2("New " + kit.useCase.noun));
        if (!newError.isEmpty()) card.addView(ui.alert(newError, "error"), Ui.matchWrap());
        card.addView(ui.field("Title", newTitle, InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES, v -> newTitle = v), Ui.matchWrap());
        card.addView(ui.text("Day", 14, t.text, true));
        FlowLayout dayChips = ui.flow(8);
        SimpleDateFormat weekday = new SimpleDateFormat("EEE", Locale.getDefault());
        SimpleDateFormat date = new SimpleDateFormat("d MMM", Locale.getDefault());
        for (Calendar d : days) {
            String key = Fill.ymd(d);
            LinearLayout chip = ui.chip(date.format(d.getTime()), weekday.format(d.getTime()), key.equals(newDay), true, false, () -> {
                newDay = key;
                renderForm();
            });
            chip.setMinimumWidth(ui.dp(70));
            dayChips.addView(chip);
        }
        card.addView(dayChips, Ui.matchWrap());
        String clock = String.format(Locale.ROOT, "%02d:%02d", newMinutes / 60, newMinutes % 60);
        card.addView(ui.stepper("Starts at", newMinutes, 0, 23 * 60 + 45, 15, clock, v -> {
            newMinutes = v;
            renderForm();
        }));
        card.addView(ui.stepper("Length (minutes)", newDuration, 15, 480, 15, null, v -> {
            newDuration = v;
            renderForm();
        }));
        card.addView(ui.field("Seats", newSeats, InputType.TYPE_CLASS_NUMBER, v -> newSeats = v.replaceAll("[^0-9]", "")), Ui.matchWrap());
        card.addView(ui.small("Times on this device's clock."));
        String label = "Add " + kit.useCase.noun;
        Button add = ui.button(label, v -> addSession());
        Ui.busy(add, adding, label);
        card.addView(add, Ui.matchWrap());
        return card;
    }

    private void renderForm() {
        if (form == null) return;
        form.removeAllViews();
        form.addView(newSessionCard(), Ui.matchWrap());
    }

    private void addSession() {
        newError = "";
        String[] ymd = newDay.split("-");
        Calendar start = Calendar.getInstance();
        start.set(Integer.parseInt(ymd[0]), Integer.parseInt(ymd[1]) - 1, Integer.parseInt(ymd[2]), newMinutes / 60, newMinutes % 60, 0);
        start.set(Calendar.MILLISECOND, 0);
        String title = newTitle.trim();
        if (title.isEmpty()) newError = "Enter a title.";
        else if (start.getTimeInMillis() < System.currentTimeMillis()) newError = "Pick a start time in the future.";
        if (!newError.isEmpty()) {
            renderForm();
            return;
        }
        int seats;
        try {
            seats = Math.max(1, Integer.parseInt(newSeats));
        } catch (NumberFormatException e) {
            seats = 1;
        }
        int capacity = seats;
        adding = true;
        renderForm();
        String startsAt = Fill.toIso(start.getTime());
        int duration = newDuration;
        call(() -> app.api().hostCreateSession(code, title, startsAt, duration, capacity), s -> {
            adding = false;
            newTitle = "";
            note = title + " added.";
            renderForm();
            load();
        }, e -> {
            adding = false;
            newError = KitApiError.messageOf(e);
            renderForm();
        });
    }
}
