// The host's side of a session: joins as moderator (admits from the lobby, can end the meeting for everyone), or, with
// observe=1 (quality review), as the silent observer: POST /host/sessions/{id}/observe, the read-only toolbar from the
// token, invite, recording and live streaming off, microphone and camera off. In demo mode the observer is visible
// (join.observerVisible) and the meeting bar says so.
package io.meethour.starterkit.ui;

import android.widget.LinearLayout;

import io.meethour.starterkit.api.KitApiError;
import io.meethour.starterkit.api.Models.Join;
import io.meethour.starterkit.kit.Conference;
import io.meethour.starterkit.kit.Features;
import io.meethour.starterkit.kit.Screens;
import io.meethour.starterkit.meeting.MeetingLauncher;
import io.meethour.starterkit.meeting.MeetingState;

import java.text.DateFormat;
import java.util.Date;
import java.util.Locale;

public class HostSessionActivity extends KitActivity {
    private String id;
    private boolean observing;
    private Join join;
    private KitApiError problem;
    private long launchId = -1;
    private LinearLayout box;

    @Override
    protected String title() {
        return "1".equals(extra("observe")) ? Features.observerCopy(kit.useCase).get("title") : kit.useCase.hostLabel + " view";
    }

    @Override
    protected void render() {
        id = extra("id");
        observing = "1".equals(extra("observe"));
        box = ui.column(16);
        content.addView(box, Ui.matchWrap());
        show();
        if (join == null && problem == null) load();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (launchId >= 0 && MeetingState.isEnded(launchId)) replace(EndedActivity.class, "who", "host");
    }

    private void load() {
        String code = app.store.hostCode();
        if (code == null) {
            hostDashboard();
            return;
        }
        problem = null;
        show();
        // The observer's name is the kit server's ("Quality reviewer"); the host joins as the use case's host label.
        call(() -> observing ? app.api().hostObserve(code, id, null) : app.api().hostJoin(code, id, kit.useCase.hostLabel), j -> {
            join = j;
            open();
        }, e -> {
            KitApiError err = e instanceof KitApiError ? (KitApiError) e : new KitApiError(String.valueOf(e.getMessage()), "unknown", 0, "", null);
            if (err.isHostAuth()) {
                app.store.clearHostCode();
                hostDashboard();
                return;
            }
            problem = err;
            show();
        });
    }

    private void open() {
        Date ends = Conference.demoEndsAt(join);
        String sub = ends == null ? null : "Demo meeting · ends " + DateFormat.getTimeInstance(DateFormat.SHORT, Locale.getDefault()).format(ends);
        try {
            if (observing) {
                Screens.ObserveModel m = Screens.observe(kit.useCase, join);
                launchId = MeetingLauncher.launch(this, m.options, new MeetingLauncher.Bar(m.title, "Leave", m.notice, null, sub));
            } else {
                launchId = MeetingLauncher.launch(this, Conference.meetHourOptions(join),
                    new MeetingLauncher.Bar(kit.useCase.hostLabel + " view", "Leave", null, null, sub));
            }
        } catch (RuntimeException e) {
            problem = new KitApiError(String.valueOf(e.getMessage()), "sdk", 0, "", null);
        }
        show();
    }

    private void show() {
        box.removeAllViews();
        if (problem != null) {
            box.addView(Problems.join(this, problem, this::load, true, null), Ui.matchWrap());
            return;
        }
        if (join == null) {
            box.addView(ui.loading(observing ? Features.observerCopy(kit.useCase).get("title") + "…" : "Starting…"));
            return;
        }
        LinearLayout c = ui.card();
        c.addView(ui.h2(title()));
        if (observing) c.addView(ui.muted(Screens.observe(kit.useCase, join).notice));
        c.addView(ui.button("Back to the " + kit.useCase.noun, v -> MeetingLauncher.resume(this)), Ui.matchWrap());
        c.addView(ui.button("Back to the dashboard", "ghost", v -> hostDashboard()), Ui.matchWrap());
        box.addView(c, Ui.matchWrap());
    }
}
