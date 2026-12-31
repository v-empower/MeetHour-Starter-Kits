// The shop on its own screen, opened from the meeting bar's Shop button (live shopping, fundraising): buy without
// leaving the show; Back returns to the meeting.
package io.meethour.starterkit.ui;

import io.meethour.starterkit.Store;
import io.meethour.starterkit.kit.Screens;

import java.util.ArrayList;

public class ShopActivity extends KitActivity {
    private ShopView shop;

    @Override
    protected String title() {
        return Screens.shop(kit.useCase, app.payments(), new ArrayList<>()).title;
    }

    @Override
    protected void render() {
        shop = new ShopView(this);
        content.addView(shop.view(), Ui.matchWrap());
        // The order form starts with the name and e-mail of the latest booking on this device.
        for (Store.SavedBooking b : app.store.bookings()) {
            shop.prefill(b.name, b.email);
            break;
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (shop != null) shop.resumed();
    }
}
