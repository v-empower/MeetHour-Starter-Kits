// Booking: free times (one-to-one), a timetable with seats (classes, webinars) or straight into the queue (support).
// A new booking goes to the payment step (paid bookings) or the waiting room, with its guest token kept on the device.
package io.meethour.starterkit.ui;

import android.text.InputType;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;

import io.meethour.starterkit.Store;
import io.meethour.starterkit.api.KitApiError;
import io.meethour.starterkit.api.Models.Booked;
import io.meethour.starterkit.api.Models.Session;
import io.meethour.starterkit.api.Models.Slot;
import io.meethour.starterkit.kit.Features;
import io.meethour.starterkit.kit.Fill;
import io.meethour.starterkit.kit.Screens;
import io.meethour.starterkit.kit.UseCase;

import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;

public class BookActivity extends KitActivity {
    private List<Calendar> days;
    private String day;
    private List<Slot> slots;
    private String timezone;
    private List<Session> sessions;
    private String pick = "";
    private String name = "";
    private String email = "";
    private String notes = "";
    private Exception loadError;
    private String error = "";
    private boolean busy;

    private LinearLayout problem;
    private LinearLayout picker;
    private LinearLayout errorBox;
    private Button submit;

    @Override
    protected String title() {
        return Screens.book(kit.useCase).title;
    }

    @Override
    protected void render() {
        UseCase u = kit.useCase;
        Screens.BookModel m = Screens.book(u);
        if (days == null) {
            days = Fill.nextWeekdays(7, Calendar.getInstance());
            day = Fill.ymd(days.get(0));
        }
        if (!m.intro.isEmpty()) content.addView(ui.muted(m.intro));
        problem = ui.column(0);
        content.addView(problem, Ui.matchWrap());
        picker = ui.card();
        picker.setVisibility("none".equals(m.picker) ? View.GONE : View.VISIBLE);
        content.addView(picker, Ui.matchWrap());

        LinearLayout form = ui.card();
        errorBox = ui.column(0);
        form.addView(errorBox, Ui.matchWrap());
        form.addView(ui.field(m.name, name, InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PERSON_NAME | InputType.TYPE_TEXT_FLAG_CAP_WORDS,
            v -> name = v), Ui.matchWrap());
        form.addView(ui.field(m.email, email, InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS, v -> email = v), Ui.matchWrap());
        if (m.notes != null) {
            form.addView(ui.field(m.notes, notes, InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES,
                v -> notes = v), Ui.matchWrap());
        }
        submit = ui.button(m.submit, v -> submit());
        submit.setTag("submit");
        Ui.busy(submit, busy, m.submit);
        form.addView(submit, Ui.matchWrap());
        content.addView(form, Ui.matchWrap());
        renderPicker();
        renderError();
        load();
    }

    private void load() {
        loadError = null;
        UseCase u = kit.useCase;
        if (UseCase.ONE_TO_ONE.equals(u.flow)) {
            slots = null;
            renderPicker();
            String d = day;
            call(() -> app.api().slots(d), r -> {
                if (!d.equals(day)) return;
                slots = r.slots;
                timezone = r.timezone;
                renderPicker();
            }, this::loadFailed);
        } else if (u.isGroupOrWebinar()) {
            call(() -> app.api().sessions(), list -> {
                sessions = list;
                if (pick.isEmpty()) {
                    for (Session s : list) {
                        if (s.seatsLeft > 0) {
                            pick = s.id;
                            break;
                        }
                    }
                }
                renderPicker();
            }, this::loadFailed);
        }
    }

    private void loadFailed(Exception e) {
        loadError = e;
        problem.removeAllViews();
        problem.addView(Problems.load(this, e, () -> {
            problem.removeAllViews();
            load();
        }), Ui.matchWrap());
        renderPicker();
    }

    private void renderPicker() {
        if (picker == null) return;
        picker.removeAllViews();
        UseCase u = kit.useCase;
        Screens.BookModel m = Screens.book(u);
        if ("none".equals(m.picker)) return;
        picker.addView(ui.h2(m.pickerTitle));
        if ("slots".equals(m.picker)) {
            LinearLayout dayRow = ui.row(8);
            SimpleDateFormat weekday = new SimpleDateFormat("EEE", Locale.getDefault());
            SimpleDateFormat date = new SimpleDateFormat("d MMM", Locale.getDefault());
            for (Calendar d : days) {
                String key = Fill.ymd(d);
                dayRow.addView(ui.chip(date.format(d.getTime()), weekday.format(d.getTime()), key.equals(day), true, false, () -> {
                    day = key;
                    pick = "";
                    load();
                }));
            }
            picker.addView(ui.sideways(dayRow), Ui.matchWrap());
            if (slots == null) {
                if (loadError == null) picker.addView(ui.loading("Loading…"));
            } else if (slots.isEmpty()) {
                picker.addView(ui.muted(m.noSlots));
            } else {
                FlowLayout times = ui.flow(8);
                times.setContentDescription("Time");
                for (Slot s : slots) {
                    LinearLayout chip = ui.chip(Fill.formatClock(s.startsAt), null, pick.equals(s.startsAt), s.available, !s.available, () -> {
                        pick = s.startsAt;
                        renderPicker();
                    });
                    chip.setMinimumWidth(ui.dp(84));
                    times.addView(chip);
                }
                picker.addView(times, Ui.matchWrap());
            }
            String zone = TimeZone.getDefault().getID();
            String note = "Times in your time zone (" + zone + ")."
                + (timezone != null && !timezone.equals(zone) ? " The " + u.hostLabel.toLowerCase(Locale.ROOT) + " works in " + timezone + "." : "");
            picker.addView(ui.small(note));
        } else {
            if (sessions == null) {
                if (loadError == null) picker.addView(ui.loading("Loading…"));
            } else if (sessions.isEmpty()) {
                picker.addView(ui.muted("Nothing scheduled yet."));
            } else {
                for (Session s : sessions) picker.addView(sessionRow(u, s), Ui.matchWrap());
            }
        }
    }

    private LinearLayout sessionRow(UseCase u, Session s) {
        boolean selected = pick.equals(s.id);
        boolean open = s.seatsLeft > 0;
        String seats = Screens.seatsLabel(u, s.seatsLeft);
        LinearLayout row = ui.column(8);
        row.setBackground(ui.rounded(selected ? t.primarySoft : t.card, selected ? t.primary : t.border, 12));
        if (selected) ((android.graphics.drawable.GradientDrawable) row.getBackground()).setStroke(ui.dp(2), Ui.color(t.primary));
        row.setPadding(ui.dp(14), ui.dp(14), ui.dp(14), ui.dp(14));
        row.setAlpha(open ? 1f : 0.55f);
        LinearLayout texts = ui.column(2);
        texts.addView(ui.text(s.title, 16, t.text, true));
        texts.addView(ui.small(Fill.formatTime(s.startsAt) + " · " + s.durationMin + " min"));
        row.addView(texts, Ui.matchWrap());
        boolean live = "live".equals(s.status);
        row.addView(ui.badge(live ? "Live · " + seats : seats, live ? "live" : open ? "neutral" : "wait"), Ui.wrap());
        row.setContentDescription(s.title + ", " + Fill.formatTime(s.startsAt) + ", " + s.durationMin + " minutes, " + seats + (selected ? ", selected" : ""));
        row.setSelected(selected);
        if (open) {
            row.setOnClickListener(v -> {
                pick = s.id;
                renderPicker();
            });
        }
        return row;
    }

    private void renderError() {
        errorBox.removeAllViews();
        if (!error.isEmpty()) errorBox.addView(ui.alert(error, "error"), Ui.matchWrap());
    }

    private void submit() {
        UseCase u = kit.useCase;
        Screens.BookModel m = Screens.book(u);
        error = "";
        boolean queue = UseCase.QUEUE.equals(u.flow);
        if (!queue && pick.isEmpty()) error = UseCase.ONE_TO_ONE.equals(u.flow) ? "Please pick a time." : "Please pick a session.";
        else if (name.trim().isEmpty()) error = "Please enter your name.";
        else if ((!queue || !email.trim().isEmpty()) && !Features.validEmail(email)) error = "Please enter a valid e-mail address.";
        renderError();
        if (!error.isEmpty()) {
            scroll.post(() -> scroll.smoothScrollTo(0, errorBox.getTop()));
            return;
        }
        busy = true;
        Ui.busy(submit, true, m.submit);
        String startsAt = UseCase.ONE_TO_ONE.equals(u.flow) ? pick : null;
        String sessionId = u.isGroupOrWebinar() ? pick : null;
        call(() -> app.api().book(name.trim(), email.trim(), notes.trim(), startsAt, sessionId), this::booked, e -> {
            busy = false;
            Ui.busy(submit, false, m.submit);
            if (e instanceof KitApiError && ((KitApiError) e).isUnreachable()) {
                loadFailed(e);
            } else {
                error = KitApiError.messageOf(e);
                renderError();
            }
            // A taken slot or a full session: show the fresh picture.
            if (e instanceof KitApiError && ("taken".equals(((KitApiError) e).code) || "full".equals(((KitApiError) e).code))) {
                pick = "";
                load();
            }
        });
    }

    private void booked(Booked r) {
        app.store.saveBooking(new Store.SavedBooking(r.booking.id, r.session.title, r.session.startsAt, r.session.durationMin,
            r.booking.name, r.booking.email), r.guestToken);
        // Paid bookings: the payment step first (the seat is held meanwhile).
        String next = Screens.book(kit.useCase).next(r.booking.paymentStatus);
        replace("pay".equals(next) ? PayActivity.class : WaitingActivity.class, "id", r.booking.id, "t", r.guestToken);
    }
}
