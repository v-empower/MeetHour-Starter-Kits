// App-wide state: the kit (theme, use case, name), the kit API client, what the kit server said about itself
// (GET /api/kit/config) and the device store.
//
// The kit server is the source of truth for the theme, the use case and the app name: it reads them from its .env
// (KIT_THEME, KIT_USE_CASE, KIT_BRAND_*), which is what the Meet Hour Studio rewrites when it themes a kit. The copy
// bundled in the app (kit.config.json + kit/catalog.json, packed in by app/build.gradle) is only the fallback while the
// server cannot be reached.
package io.meethour.starterkit;

import android.app.Application;
import android.content.Context;

import io.meethour.starterkit.api.HttpTransport;
import io.meethour.starterkit.api.KitApi;
import io.meethour.starterkit.api.KitApiError;
import io.meethour.starterkit.api.Models.ServerConfig;
import io.meethour.starterkit.api.Transport;
import io.meethour.starterkit.kit.Catalog;
import io.meethour.starterkit.kit.Features;
import io.meethour.starterkit.kit.Kit;
import io.meethour.starterkit.kit.KitConfig;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;

public class KitApp extends Application {
    private static KitApp instance;

    public static KitApp get() {
        return instance;
    }

    public Catalog catalog;
    public KitConfig bundledConfig;
    public Store store;

    /** The kit shown right now: the kit server's, or the bundled one until it answers. */
    public Kit kit;
    /** "server" or "bundled". */
    public String source = "bundled";
    /** "demo" or "live" once the kit server answered, else null. */
    public String mode;
    public String hostCodeHint;
    /** "loading", "ok", "unreachable" or "error". */
    public String server = "loading";
    public KitApiError serverError;
    private boolean paymentsSaid;
    private Features.KitPayments serverPayments;

    /** Off in the screen tests (no theme photo download). */
    public boolean loadPhotos = true;

    private Transport transport = new HttpTransport();
    private KitApi api;
    private boolean refreshing;
    private final List<Runnable> listeners = new ArrayList<>();

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        store = new Store(this);
        catalog = Catalog.from(readAssetJson(this, "kit/catalog.json"));
        bundledConfig = KitConfig.from(readAssetJson(this, "kit.config.json"));
        kit = catalog.themes.isEmpty() || catalog.useCases.isEmpty() ? null : Kit.resolve(catalog, bundledConfig);
    }

    static org.json.JSONObject readAssetJson(Context context, String name) {
        try (InputStream in = context.getAssets().open(name); java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream()) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return new org.json.JSONObject(out.toString("UTF-8"));
        } catch (IOException | org.json.JSONException e) {
            return null;
        }
    }

    /** The kit server's address: Settings, else kit.config.json apiUrl, else the emulator host on apiPort. */
    public String apiBase() {
        String override = store.apiUrl();
        return override != null ? KitApi.normaliseBase(override) : defaultApiBase();
    }

    /** The address from kit.config.json alone (what Settings goes back to). */
    public String defaultApiBase() {
        return KitApi.resolveApiBase(bundledConfig.apiUrl, "android", bundledConfig.apiPort);
    }

    public KitApi api() {
        String base = apiBase();
        if (api == null || !api.baseUrl.equals(KitApi.normaliseBase(base))) api = new KitApi(base, transport);
        return api;
    }

    /** How this kit takes payments (paid bookings or a shop), null when it takes none; provider null until the server says. */
    public Features.KitPayments payments() {
        return kit == null ? null : Features.resolvePayments(kit.useCase, paymentsSaid, serverPayments);
    }

    /** Asks the kit server for its theme, use case and mode; screens hear about it through listeners. */
    public void refreshServer() {
        if (refreshing) return;
        refreshing = true;
        Async.run(() -> api().config(), config -> {
            refreshing = false;
            applyServerConfig(config);
        }, e -> {
            refreshing = false;
            KitApiError err = e instanceof KitApiError ? (KitApiError) e
                : new KitApiError(String.valueOf(e.getMessage()), "network", 0, apiBase() + "/api/kit/config", null);
            server = err.isUnreachable() ? "unreachable" : "error";
            serverError = err;
            notifyListeners();
        });
    }

    /** What GET /api/kit/config answered. */
    public void applyServerConfig(ServerConfig config) {
        Kit fromServer = Kit.fromServer(config.raw);
        if (fromServer != null) {
            kit = fromServer;
            source = "server";
        }
        mode = config.mode;
        hostCodeHint = config.hostCodeHint;
        paymentsSaid = config.paymentsSaid;
        serverPayments = config.payments;
        server = "ok";
        serverError = null;
        notifyListeners();
    }

    /** Back to the bundled kit (Settings changed the server address). */
    public void resetServerState() {
        kit = Kit.resolve(catalog, bundledConfig);
        source = "bundled";
        mode = null;
        hostCodeHint = null;
        paymentsSaid = false;
        serverPayments = null;
        server = "loading";
        serverError = null;
        api = null;
        notifyListeners();
    }

    public void addListener(Runnable r) {
        if (!listeners.contains(r)) listeners.add(r);
    }

    public void removeListener(Runnable r) {
        listeners.remove(r);
    }

    private void notifyListeners() {
        for (Runnable r : new ArrayList<>(listeners)) r.run();
    }

    // ---- Tests ------------------------------------------------------------------------------------------------------

    /** Tests: answer kit API calls with a fake server. */
    public void setTransport(Transport t) {
        transport = t;
        api = null;
    }

    /** Tests: show a given kit as if the kit server had answered with it. */
    public void showKit(Kit k, String newMode, boolean said, Features.KitPayments payments) {
        kit = k;
        source = "server";
        mode = newMode;
        hostCodeHint = "demo".equals(newMode) ? "demo" : null;
        paymentsSaid = said;
        serverPayments = payments;
        server = "ok";
        serverError = null;
        notifyListeners();
    }
}
