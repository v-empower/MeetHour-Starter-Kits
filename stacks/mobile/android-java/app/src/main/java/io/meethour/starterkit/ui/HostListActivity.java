// Host dashboard › Contacts / Recordings: a list from the kit server (your Meet Hour account in live mode).
package io.meethour.starterkit.ui;

import android.widget.LinearLayout;

import io.meethour.starterkit.api.KitApiError;
import io.meethour.starterkit.api.Models.Contact;
import io.meethour.starterkit.api.Models.Recording;

import java.util.List;

public class HostListActivity extends KitActivity {
    private LinearLayout box;

    private boolean recordings() {
        return "recordings".equals(extra("kind"));
    }

    @Override
    protected String title() {
        return recordings() ? "Recordings" : "Contacts";
    }

    @Override
    protected void render() {
        box = ui.column(12);
        content.addView(box, Ui.matchWrap());
        load();
    }

    private void load() {
        String code = app.store.hostCode();
        if (code == null) {
            hostDashboard();
            return;
        }
        box.removeAllViews();
        box.addView(ui.loading("Loading…"));
        if (recordings()) {
            call(() -> app.api().hostRecordings(code), this::showRecordings, this::failed);
        } else {
            call(() -> app.api().hostContacts(code), this::showContacts, this::failed);
        }
    }

    private void failed(Exception e) {
        if (e instanceof KitApiError && ((KitApiError) e).isHostAuth()) {
            app.store.clearHostCode();
            hostDashboard();
            return;
        }
        box.removeAllViews();
        box.addView(Problems.load(this, e, this::load), Ui.matchWrap());
    }

    private void showContacts(List<Contact> list) {
        box.removeAllViews();
        if (list.isEmpty()) box.addView(ui.muted("No contacts yet."));
        for (Contact c : list) box.addView(ui.listRow(c.name, c.email), Ui.matchWrap());
    }

    private void showRecordings(List<Recording> list) {
        box.removeAllViews();
        if (list.isEmpty()) {
            box.addView(ui.muted("live".equals(app.mode) ? "No recordings yet."
                : "Recordings of your meetings show here when you use your own account (recording is on Pro plans and up)."));
        }
        for (Recording r : list) {
            String sub = r.date + (r.date.isEmpty() || r.duration.isEmpty() ? "" : " · ") + r.duration;
            box.addView(ui.listRow(r.name, sub), Ui.matchWrap());
        }
    }
}
