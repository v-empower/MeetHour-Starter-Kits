// What the app keeps on this device, in its private SharedPreferences (never backed up: allowBackup is off):
//  - the host code, after a successful sign-in;
//  - each booking's private guest token (the only key to that booking), and a short list of recent bookings so the home
//    screen can offer them again (with the name and e-mail, to fill in the shop's order form);
//  - each order's private token (the only key to GET /orders/{id}) and a short list of recent orders with their status;
//  - the kit server address, when it was changed in Settings.
package io.meethour.starterkit;

import android.content.Context;
import android.content.SharedPreferences;

import io.meethour.starterkit.kit.Json;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

public final class Store {
    private static final String HOST_CODE = "hostCode";
    private static final String BOOKINGS = "bookings";
    private static final String ORDERS = "orders";
    private static final String API_URL = "apiUrl";
    private static final int MAX_SAVED = 5;
    private static final int MAX_ORDERS = 10;

    private final SharedPreferences prefs;

    public Store(Context context) {
        prefs = context.getSharedPreferences("io.meethour.starterkit", Context.MODE_PRIVATE);
    }

    private static String tokenKey(String bookingId) {
        return "booking." + bookingId.replaceAll("[^A-Za-z0-9._-]", "_");
    }

    private static String orderKey(String orderId) {
        return "order." + orderId.replaceAll("[^A-Za-z0-9._-]", "_");
    }

    // ---- Host -----------------------------------------------------------------------------------------------------

    public String hostCode() {
        return prefs.getString(HOST_CODE, null);
    }

    public void setHostCode(String code) {
        prefs.edit().putString(HOST_CODE, code).apply();
    }

    public void clearHostCode() {
        prefs.edit().remove(HOST_CODE).apply();
    }

    // ---- Server address -------------------------------------------------------------------------------------------

    /** The address set in Settings, or null (then kit.config.json decides). */
    public String apiUrl() {
        String v = prefs.getString(API_URL, null);
        return v == null || v.trim().isEmpty() ? null : v.trim();
    }

    public void setApiUrl(String url) {
        if (url == null || url.trim().isEmpty()) prefs.edit().remove(API_URL).apply();
        else prefs.edit().putString(API_URL, url.trim()).apply();
    }

    // ---- Bookings -------------------------------------------------------------------------------------------------

    /** A booking remembered on this device. */
    public static final class SavedBooking {
        public final String id, title, startsAt, name, email;
        public final int durationMin;

        public SavedBooking(String id, String title, String startsAt, int durationMin, String name, String email) {
            this.id = id;
            this.title = title;
            this.startsAt = startsAt;
            this.durationMin = durationMin;
            this.name = name;
            this.email = email;
        }

        JSONObject json() {
            return Json.of("id", id, "title", title, "startsAt", startsAt, "durationMin", durationMin, "name", name, "email", email);
        }

        static SavedBooking from(JSONObject o) {
            return new SavedBooking(Json.str(o, "id"), Json.str(o, "title"), Json.str(o, "startsAt"), Json.intOr(o, "durationMin", 30),
                Json.str(o, "name"), Json.str(o, "email"));
        }
    }

    public String bookingToken(String bookingId) {
        return prefs.getString(tokenKey(bookingId), null);
    }

    public List<SavedBooking> bookings() {
        List<SavedBooking> out = new ArrayList<>();
        for (JSONObject o : readList(BOOKINGS)) if (!Json.str(o, "id").isEmpty()) out.add(SavedBooking.from(o));
        return out;
    }

    /** Remember a booking and its guest token (newest first, the last few only). */
    public void saveBooking(SavedBooking booking, String token) {
        SharedPreferences.Editor e = prefs.edit().putString(tokenKey(booking.id), token);
        List<SavedBooking> list = bookings();
        JSONArray keep = new JSONArray();
        keep.put(booking.json());
        int kept = 1;
        for (SavedBooking b : list) {
            if (b.id.equals(booking.id)) continue;
            if (kept < MAX_SAVED) {
                keep.put(b.json());
                kept++;
            } else {
                e.remove(tokenKey(b.id));
            }
        }
        e.putString(BOOKINGS, keep.toString()).apply();
    }

    public void forgetBooking(String bookingId) {
        JSONArray keep = new JSONArray();
        for (SavedBooking b : bookings()) if (!b.id.equals(bookingId)) keep.put(b.json());
        prefs.edit().remove(tokenKey(bookingId)).putString(BOOKINGS, keep.toString()).apply();
    }

    // ---- Orders ---------------------------------------------------------------------------------------------------

    /** An order placed on this device. */
    public static final class SavedOrder {
        public final String id, productName, currency, status, createdAt, buyerName, buyerEmail;
        public final int quantity, amount;

        public SavedOrder(String id, String productName, int quantity, int amount, String currency, String status, String createdAt,
                          String buyerName, String buyerEmail) {
            this.id = id;
            this.productName = productName;
            this.quantity = quantity;
            this.amount = amount;
            this.currency = currency;
            this.status = status;
            this.createdAt = createdAt;
            this.buyerName = buyerName;
            this.buyerEmail = buyerEmail;
        }

        JSONObject json() {
            return Json.of("id", id, "productName", productName, "quantity", quantity, "amount", amount, "currency", currency,
                "status", status, "createdAt", createdAt, "buyerName", buyerName, "buyerEmail", buyerEmail);
        }

        static SavedOrder from(JSONObject o) {
            return new SavedOrder(Json.str(o, "id"), Json.str(o, "productName"), Json.intOr(o, "quantity", 1), Json.intOr(o, "amount", 0),
                Json.strOr(o, "currency", "USD"), Json.strOr(o, "status", "unpaid"), Json.str(o, "createdAt"), Json.str(o, "buyerName"),
                Json.str(o, "buyerEmail"));
        }

        public SavedOrder withStatus(String newStatus) {
            return new SavedOrder(id, productName, quantity, amount, currency, newStatus, createdAt, buyerName, buyerEmail);
        }
    }

    public String orderToken(String orderId) {
        return prefs.getString(orderKey(orderId), null);
    }

    public List<SavedOrder> orders() {
        List<SavedOrder> out = new ArrayList<>();
        for (JSONObject o : readList(ORDERS)) if (!Json.str(o, "id").isEmpty()) out.add(SavedOrder.from(o));
        return out;
    }

    /** Remember an order and its token (newest first, the last few only). */
    public void saveOrder(SavedOrder order, String token) {
        SharedPreferences.Editor e = prefs.edit().putString(orderKey(order.id), token);
        JSONArray keep = new JSONArray();
        keep.put(order.json());
        int kept = 1;
        for (SavedOrder o : orders()) {
            if (o.id.equals(order.id)) continue;
            if (kept < MAX_ORDERS) {
                keep.put(o.json());
                kept++;
            } else {
                e.remove(orderKey(o.id));
            }
        }
        e.putString(ORDERS, keep.toString()).apply();
    }

    /** A fresh status from GET /orders/{id}. */
    public void updateOrderStatus(String orderId, String status) {
        JSONArray list = new JSONArray();
        for (SavedOrder o : orders()) list.put((o.id.equals(orderId) ? o.withStatus(status) : o).json());
        prefs.edit().putString(ORDERS, list.toString()).apply();
    }

    public void forgetOrder(String orderId) {
        JSONArray keep = new JSONArray();
        for (SavedOrder o : orders()) if (!o.id.equals(orderId)) keep.put(o.json());
        prefs.edit().remove(orderKey(orderId)).putString(ORDERS, keep.toString()).apply();
    }

    private List<JSONObject> readList(String key) {
        String raw = prefs.getString(key, null);
        if (raw == null) return new ArrayList<>();
        try {
            return new ArrayList<>(Json.objects(new JSONArray(raw)));
        } catch (JSONException e) {
            return new ArrayList<>();
        }
    }
}
