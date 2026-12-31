// The shop (live shopping, fundraising: payment.mode "products"), on the home screen and over the meeting: the kit's
// products (GET /api/kit/products), an order form (name, e-mail, quantity) that places the order (POST /api/kit/orders),
// and this device's orders with their status (GET /api/kit/orders/{id} with the order's token). Test payments are paid
// at once; with Stripe the app opens Checkout in the system browser and asks for the orders again when it comes back.
package io.meethour.starterkit.ui;

import android.content.Intent;
import android.net.Uri;
import android.text.InputType;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import io.meethour.starterkit.Store;
import io.meethour.starterkit.api.KitApiError;
import io.meethour.starterkit.api.Models.OrderAnswer;
import io.meethour.starterkit.api.Models.Product;
import io.meethour.starterkit.kit.Features;
import io.meethour.starterkit.kit.Fill;
import io.meethour.starterkit.kit.Screens;

import java.util.ArrayList;
import java.util.List;

final class ShopView {
    private final KitActivity a;
    private final LinearLayout box;
    private List<Product> products;
    private Exception loadError;
    private String open;
    private String name = "";
    private String email = "";
    private int quantity = 1;
    private boolean busy;
    private String note = "";
    private String error = "";
    /** Stripe Checkout is open in the browser: ask for the orders again when the app is back in front. */
    private boolean away;

    ShopView(KitActivity activity) {
        a = activity;
        box = a.ui.column(14);
        box.setTag("shop");
        // The order form starts with the name and e-mail of the latest booking on this device.
        for (Store.SavedBooking b : a.app.store.bookings()) {
            if (!b.name.isEmpty() || !b.email.isEmpty()) {
                name = b.name;
                email = b.email;
                break;
            }
        }
    }

    LinearLayout view() {
        render();
        loadProducts();
        refreshOrders();
        return box;
    }

    /** The booking's name and e-mail, once known (never over what the person typed). */
    void prefill(String bookingName, String bookingEmail) {
        if (name.isEmpty() && bookingName != null) name = bookingName;
        if (email.isEmpty() && bookingEmail != null) email = bookingEmail;
        render();
    }

    /** The screen came back to the front. */
    void resumed() {
        if (away) refreshOrders();
    }

    private void loadProducts() {
        loadError = null;
        a.call(() -> a.app.api().products(), list -> {
            products = list;
            render();
        }, e -> {
            loadError = e;
            render();
        });
    }

    void refreshOrders() {
        List<Store.SavedOrder> unpaid = new ArrayList<>();
        for (Store.SavedOrder o : a.app.store.orders()) if (!"paid".equals(o.status)) unpaid.add(o);
        render();
        for (Store.SavedOrder o : unpaid) {
            String token = a.app.store.orderToken(o.id);
            if (token == null) continue;
            a.call(() -> a.app.api().getOrder(o.id, token), order -> {
                a.app.store.updateOrderStatus(o.id, order.status);
                if (!hasUnpaid()) away = false;
                render();
            }, e -> {
                // Gone from the kit server (a fresh store): forget it here too.
                if (e instanceof KitApiError && ((KitApiError) e).status == 404) {
                    a.app.store.forgetOrder(o.id);
                    render();
                }
            });
        }
    }

    private boolean hasUnpaid() {
        for (Store.SavedOrder o : a.app.store.orders()) if (!"paid".equals(o.status)) return true;
        return false;
    }

    private void buy(Product p) {
        error = "";
        note = "";
        String problem = Features.buyerProblem(name, email);
        if (!problem.isEmpty()) {
            error = problem;
            render();
            return;
        }
        busy = true;
        render();
        int qty = Features.clampQuantity(quantity);
        a.call(() -> a.app.api().order(p.id, qty, name.trim(), email.trim(), null), r -> placed(r), e -> {
            busy = false;
            error = KitApiError.messageOf(e);
            render();
        });
    }

    private void placed(OrderAnswer r) {
        a.app.store.saveOrder(new Store.SavedOrder(r.order.id, r.order.productName, r.order.quantity, r.order.amount, r.order.currency,
            r.order.status, r.order.createdAt, r.order.buyerName, r.order.buyerEmail), r.orderToken);
        busy = false;
        open = null;
        Screens.ShopModel copy = Screens.shop(a.kit.useCase, a.app.payments(), new ArrayList<>());
        Features.Outcome out = Features.orderOutcome(r.order.status, r.checkoutUrl);
        if (out.kind == Features.OutcomeKind.PAID) {
            note = copy.ordered;
        } else if (out.kind == Features.OutcomeKind.CHECKOUT) {
            note = copy.back;
            away = true;
            a.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(out.url)));
        } else {
            note = copy.unpaid;
        }
        render();
    }

    private void render() {
        box.removeAllViews();
        Ui ui = a.ui;
        Screens.ShopModel m = Screens.shop(a.kit.useCase, a.app.payments(), products == null ? new ArrayList<>() : products);
        box.addView(ui.h2(m.title));
        if (m.testNotice != null) box.addView(ui.small(m.testNotice));
        if (loadError != null) box.addView(Problems.load(a, loadError, this::loadProducts), Ui.matchWrap());
        if (!note.isEmpty()) box.addView(ui.alert(note, "info"), Ui.matchWrap());
        if (products == null) {
            if (loadError == null) box.addView(ui.loading("Loading…"));
        } else if (products.isEmpty()) {
            box.addView(ui.muted("Nothing on offer right now."));
        } else {
            for (int i = 0; i < products.size(); i++) box.addView(productCard(products.get(i), m.items.get(i), m), Ui.matchWrap());
        }
        List<Store.SavedOrder> orders = a.app.store.orders();
        if (!orders.isEmpty()) {
            LinearLayout card = ui.card();
            card.addView(ui.h3(m.ordersTitle));
            boolean unpaid = false;
            for (Store.SavedOrder o : orders) {
                boolean paid = "paid".equals(o.status);
                unpaid |= !paid;
                card.addView(ui.listRow(o.productName + (o.quantity > 1 ? " × " + o.quantity : ""),
                    Features.formatMoney(o.amount, o.currency) + " · " + Fill.formatTime(o.createdAt),
                    ui.badge(paid ? m.paid : m.unpaid, paid ? "live" : "wait")), Ui.matchWrap());
            }
            if (unpaid) {
                card.addView(ui.small(m.back));
                card.addView(ui.smallButton("Refresh", "ghost", v -> refreshOrders()), Ui.wrap());
            }
            box.addView(card, Ui.matchWrap());
        }
    }

    private LinearLayout productCard(Product p, Screens.ShopItem item, Screens.ShopModel m) {
        Ui ui = a.ui;
        LinearLayout card = ui.card();
        LinearLayout top = ui.row(14);
        top.setGravity(Gravity.TOP);
        TextView icon = ui.text(item.name.isEmpty() ? "•" : item.name.substring(0, 1).toUpperCase(), 22, a.t.link, true);
        icon.setGravity(Gravity.CENTER);
        icon.setBackground(ui.rounded(a.t.primarySoft, null, 12));
        top.addView(icon, new LinearLayout.LayoutParams(ui.dp(56), ui.dp(56)));
        LinearLayout texts = ui.column(2);
        texts.addView(ui.h3(item.name));
        if (!item.description.isEmpty()) texts.addView(ui.text(item.description, 15, a.t.muted, false));
        TextView price = ui.text(item.price, 17, a.t.text, true);
        texts.addView(price);
        top.addView(texts, Ui.fill());
        card.addView(top, Ui.matchWrap());
        if (p.id.equals(open)) {
            if (!error.isEmpty()) card.addView(ui.alert(error, "error"), Ui.matchWrap());
            card.addView(ui.field(m.nameLabel, name, InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PERSON_NAME, v -> name = v), Ui.matchWrap());
            card.addView(ui.field(m.emailLabel, email, InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS, v -> email = v), Ui.matchWrap());
            card.addView(ui.stepper(m.quantity, quantity, 1, Features.MAX_QUANTITY, 1, null, q -> {
                quantity = q;
                render();
            }));
            String label = m.orderButton(p.price, p.currency, quantity);
            Button order = ui.button(label, v -> buy(p));
            order.setTag("buy-" + p.id);
            Ui.busy(order, busy, label);
            card.addView(order, Ui.matchWrap());
            Button cancel = ui.smallButton("Cancel", "ghost", v -> {
                open = null;
                render();
            });
            Ui.enabled(cancel, !busy);
            card.addView(cancel, Ui.wrap());
        } else {
            Button choose = ui.button(m.buy, "secondary", v -> {
                open = p.id;
                quantity = 1;
                error = "";
                note = "";
                render();
            });
            choose.setContentDescription(item.buyLabel);
            card.addView(choose, Ui.matchWrap());
        }
        return card;
    }
}
