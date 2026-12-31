package io.meethour.starterkit;

import io.meethour.starterkit.kit.Conference;
import io.meethour.starterkit.kit.Http;
import io.meethour.starterkit.kit.Kit;
import io.meethour.starterkit.kit.KitEnv;
import io.meethour.starterkit.kit.KitService;
import io.meethour.starterkit.kit.MeetHour;
import io.meethour.starterkit.kit.Store;
import io.meethour.starterkit.kit.Stripe;

/**
 * The kit's parts, wired by hand (no framework): settings (.env), theme and use case (kit.config.json + the catalog),
 * the SQLite store, the Meet Hour client, Stripe, and the kit API's logic. The servlets get one App.
 */
public final class App {

    public final KitEnv env;
    public final Kit kit;
    public final Http http = new Http();
    public final Store store;
    public final Conference look;
    public final MeetHour meethour;
    public final Stripe stripe;
    public final KitService service;

    public App(KitEnv env) {
        this.env = env;
        this.kit = new Kit(env);
        this.store = new Store(env);
        this.look = new Conference(kit, store);
        this.meethour = new MeetHour(kit, http);
        this.stripe = new Stripe(kit, http);
        this.service = new KitService(kit, store, look, meethour, stripe, http);
    }
}
