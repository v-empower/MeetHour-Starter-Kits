// Settings: the kit server's address (the kit's web app, which serves the kit API). The default comes from
// mobile/kit.config.json (apiUrl, else the emulator's host on apiPort); on a phone, enter your computer's address and the
// web app's port. Shows what the kit server answered: mode, theme and use case.
package io.meethour.starterkit.ui;

import android.text.InputType;
import android.widget.Button;
import android.widget.LinearLayout;

import io.meethour.starterkit.api.KitApi;
import io.meethour.starterkit.api.KitApiError;
import io.meethour.starterkit.kit.Json;

import java.util.ArrayList;
import java.util.List;

public class SettingsActivity extends KitActivity {
    private String address;
    private String result = "";
    private String resultTone = "info";
    private boolean testing;

    @Override
    protected String title() {
        return "Settings";
    }

    @Override
    protected void render() {
        if (address == null) address = app.apiBase();
        LinearLayout c = ui.card();
        c.addView(ui.h2("Kit server"));
        c.addView(ui.muted("The address of the kit's web app (it serves the kit API the app uses). From mobile/kit.config.json: "
            + app.defaultApiBase() + ". On a phone, use your computer's address and the web app's port, for example http://192.168.1.20:3000."));
        LinearLayout field = ui.field("Address", address, InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI, v -> address = v);
        c.addView(field, Ui.matchWrap());
        if (!result.isEmpty()) c.addView(ui.alert(result, resultTone), Ui.matchWrap());
        Button save = ui.button("Save and connect", v -> save());
        save.setTag("save");
        c.addView(save, Ui.matchWrap());
        Button test = ui.button("Test the connection", "ghost", v -> test());
        Ui.busy(test, testing, "Test the connection");
        c.addView(test, Ui.matchWrap());
        c.addView(ui.button("Use the address from kit.config.json", "ghost", v -> {
            address = app.defaultApiBase();
            app.store.setApiUrl(null);
            app.resetServerState();
            app.refreshServer();
            result = "Back to " + address + ".";
            resultTone = "info";
            content.removeAllViews();
            render();
        }), Ui.matchWrap());
        content.addView(c, Ui.matchWrap());

        LinearLayout about = ui.card();
        about.addView(ui.h2("This kit"));
        List<String[]> rows = new ArrayList<>();
        rows.add(new String[] {"Server", app.apiBase()});
        rows.add(new String[] {"Status", "ok".equals(app.server) ? "Connected" : "unreachable".equals(app.server) ? "Not reachable" : "loading".equals(app.server) ? "Connecting…" : "Error"});
        rows.add(new String[] {"Mode", app.mode == null ? "–" : "demo".equals(app.mode) ? "Demo" : "Live"});
        rows.add(new String[] {"Theme", kit.theme.name + " (" + kit.theme.key + ")"});
        rows.add(new String[] {"Use case", kit.useCase.name + " (" + kit.useCase.key + ")"});
        rows.add(new String[] {"From", "server".equals(app.source) ? "The kit server" : "Packaged in the app"});
        about.addView(ui.keyValue(rows), Ui.matchWrap());
        content.addView(about, Ui.matchWrap());
    }

    private void save() {
        String clean = KitApi.normaliseBase(address);
        if (clean.isEmpty()) {
            result = "Enter an address, for example http://10.0.2.2:3000.";
            resultTone = "error";
        } else {
            address = clean;
            app.store.setApiUrl(clean.equals(app.defaultApiBase()) ? null : clean);
            app.resetServerState();
            app.refreshServer();
            result = "Saved: " + clean + ".";
            resultTone = "info";
        }
        content.removeAllViews();
        render();
    }

    private void test() {
        String base = KitApi.normaliseBase(address);
        testing = true;
        content.removeAllViews();
        render();
        call(() -> new KitApi(base, new io.meethour.starterkit.api.HttpTransport(), 8000).health(), h -> {
            testing = false;
            result = "The kit server answered: " + Json.str(h, "mode") + " mode, theme " + Json.str(h, "theme") + ", use case " + Json.str(h, "useCase") + ".";
            resultTone = "info";
            content.removeAllViews();
            render();
        }, e -> {
            testing = false;
            result = KitApiError.messageOf(e);
            resultTone = "error";
            content.removeAllViews();
            render();
        });
    }

    @Override
    protected void serverChanged() {
        super.serverChanged();
        content.removeAllViews();
        render();
    }
}
