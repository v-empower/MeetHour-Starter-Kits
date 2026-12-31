// Every theme × every use case (kit/catalog.json: the 22 dashboard themes + "My brand", the 18 use cases): the theme
// tokens in light and dark, and what each main screen shows (kit/Screens.java, the models the screens render): home,
// booking, waiting room, the meeting, the host dashboard, plus the payment step, the shop and the silent observer where
// the use case has them. One test per cell, named "<theme> × <use case>". The same checks as the React Native app's
// __tests__/matrix.test.ts.
package io.meethour.starterkit;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import io.meethour.starterkit.api.Models.Booking;
import io.meethour.starterkit.api.Models.Join;
import io.meethour.starterkit.api.Models.Product;
import io.meethour.starterkit.api.Models.Session;
import io.meethour.starterkit.kit.Conference;
import io.meethour.starterkit.kit.Features;
import io.meethour.starterkit.kit.Json;
import io.meethour.starterkit.kit.Kit;
import io.meethour.starterkit.kit.Screens;
import io.meethour.starterkit.kit.Tokens;
import io.meethour.starterkit.kit.UseCase;

import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.junit.runners.Parameterized;

import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;
import java.util.regex.Pattern;

@RunWith(Parameterized.class)
public class ScreenMatrixTest {
    @Parameterized.Parameters(name = "{0} × {1}")
    public static Collection<Object[]> cells() {
        List<Object[]> out = new ArrayList<>();
        for (String theme : TestKit.themes()) for (String useCase : TestKit.useCases()) out.add(new Object[] {theme, useCase});
        return out;
    }

    private final String themeKey;
    private final String useCaseKey;

    public ScreenMatrixTest(String themeKey, String useCaseKey) {
        this.themeKey = themeKey;
        this.useCaseKey = useCaseKey;
    }

    private static final Pattern PLACEHOLDER = Pattern.compile("\\{\\w+\\}");
    private static final Pattern BROKEN = Pattern.compile("\\bundefined\\b|\\bnull\\b|NaN");

    /** Every text a model shows is there and filled in: no "{noun}" left, nothing "null". */
    static void expectFilled(Object value, String path) {
        if (value == null) return;
        if (value instanceof String) {
            String s = (String) value;
            if (PLACEHOLDER.matcher(s).find()) fail(path + " has an unfilled placeholder: \"" + s + "\"");
            if (BROKEN.matcher(s).find()) fail(path + " shows \"" + s + "\"");
        } else if (value instanceof String[]) {
            String[] a = (String[]) value;
            for (int i = 0; i < a.length; i++) expectFilled(a[i], path + "[" + i + "]");
        } else if (value instanceof List) {
            List<?> l = (List<?>) value;
            for (int i = 0; i < l.size(); i++) expectFilled(l.get(i), path + "[" + i + "]");
        } else if (value.getClass().getName().startsWith("io.meethour.starterkit.kit.Screens")) {
            for (Field f : value.getClass().getDeclaredFields()) {
                if (Modifier.isStatic(f.getModifiers()) || !Modifier.isPublic(f.getModifiers()) || f.getName().equals("options")) continue;
                try {
                    expectFilled(f.get(value), path + "." + f.getName());
                } catch (IllegalAccessException e) {
                    throw new AssertionError(e);
                }
            }
        }
    }

    private static void nonEmpty(String... texts) {
        for (String t : texts) assertTrue("empty text", t != null && !t.trim().isEmpty());
    }

    // What must be readable, light and dark: [what, foreground, background, ratio].
    private static final Object[][] READABLE = {
        {"button text", "onPrimary", "primary", 4.5},
        {"body text", "text", "bg", 7.0},
        {"muted text on cards", "muted", "card", 4.5},
        {"links", "link", "card", 4.5},
        {"band text", "bandText", "bandBg", 4.5},
        {"waiting badge", "waitText", "waitBg", 4.5},
        {"live badge", "liveText", "liveBg", 4.5},
    };

    private static String token(Tokens tk, String name) {
        try {
            return (String) Tokens.class.getField(name).get(tk);
        } catch (ReflectiveOperationException e) {
            throw new AssertionError(e);
        }
    }

    private static boolean off(Object v) {
        return Boolean.FALSE.equals(v) || "false".equals(v) || (v instanceof Number && ((Number) v).intValue() == 0);
    }

    @Test
    public void cell() {
        Kit kit = TestKit.kitFor(themeKey, useCaseKey);
        UseCase u = kit.useCase;
        assertEquals(themeKey, kit.theme.key);
        assertEquals(useCaseKey, u.key);
        if (themeKey.equals("my-brand")) {
            assertEquals("Acme Health", kit.appName);
            assertEquals("#1f6feb", kit.theme.primary);
        }
        Features.KitPayments payments = Features.resolvePayments(u, true, TestKit.serverPayments(u));
        boolean sellsBookings = u.payment != null && "booking".equals(u.payment.mode);
        boolean sellsProducts = u.payment != null && "products".equals(u.payment.mode);

        // Theme tokens, light and dark: every text readable.
        for (boolean dark : new boolean[] {false, true}) {
            Tokens tk = Tokens.of(kit.theme, dark);
            assertEquals(dark, tk.dark);
            for (Object[] r : READABLE) {
                double value = Tokens.contrast(token(tk, (String) r[1]), token(tk, (String) r[2]));
                if (value < (double) r[3]) {
                    fail((dark ? "dark" : "light") + ": " + r[0] + " " + token(tk, (String) r[1]) + " on " + token(tk, (String) r[2])
                        + " is " + String.format("%.2f", value) + ":1, needs " + r[3] + ":1");
                }
            }
        }

        // Home: theme texts, the use case's call to action, the shop, the credit line.
        Screens.HomeModel home = Screens.home(kit, payments);
        expectFilled(home, "home");
        nonEmpty(home.kicker, home.title, home.lead, home.cta, home.featuresTitle, home.videoTitle);
        assertEquals(kit.theme.features.size(), home.features.size());
        assertFalse(home.steps.isEmpty());
        assertEquals(UseCase.QUEUE.equals(u.flow) || u.pages.contains("book") ? "book" : "host", home.ctaTarget);
        assertEquals(sellsProducts, home.shop);
        assertEquals(!u.whiteLabel, home.credit.contains("Meet Hour"));

        // Booking (use cases with public booking): the picker for the flow, the form, where it goes next.
        if (home.ctaTarget.equals("book")) {
            Screens.BookModel book = Screens.book(u);
            expectFilled(book, "book");
            nonEmpty(book.title, book.name, book.email, book.submit);
            assertEquals(UseCase.ONE_TO_ONE.equals(u.flow) ? "slots" : UseCase.QUEUE.equals(u.flow) ? "none" : "sessions", book.picker);
            assertEquals(sellsBookings ? "pay" : "waiting", book.next(TestKit.booking(u).paymentStatus));
            if (book.picker.equals("sessions")) assertFalse(Screens.seatsLabel(u, 3).contains("{"));
        }

        // Waiting room: pay first for paid bookings, else check in / wait / join by the use case's rules.
        Session s = TestKit.session(u);
        Screens.WaitingModel first = Screens.waiting(u, TestKit.booking(u), s, payments, "demo");
        expectFilled(first, "waiting");
        nonEmpty(first.title, first.text);
        // Demo bookings say nothing is scheduled ahead; live ones do not.
        assertEquals(Features.demoCopy(u).get("booked"), first.demoNote);
        assertNull(Screens.waiting(u, TestKit.booking(u), s, payments, "live").demoNote);
        if (sellsBookings) {
            assertEquals(Screens.WaitingAction.PAY, first.action);
            assertEquals("Pay " + Features.formatMoney(u.payment.price, u.payment.currency), first.button);
            assertEquals(Features.payCopy(u).get("test"), first.testNotice);
            Screens.WaitingModel paid = Screens.waiting(u, TestKit.booking(u, "booked", "paid"), s, payments, null);
            assertTrue(paid.action != Screens.WaitingAction.PAY);
            boolean saysPaid = false;
            for (String[] row : paid.rows) saysPaid |= row[1].endsWith(Features.payCopy(u).get("paid"));
            assertTrue(saysPaid);
        } else if (u.admit) {
            assertEquals(UseCase.QUEUE.equals(u.flow) ? Screens.WaitingAction.WAIT : Screens.WaitingAction.CHECKIN, first.action);
            assertTrue(Screens.waiting(u, TestKit.booking(u, "admitted", null), s, payments, null).autoOpen);
        } else {
            assertEquals(Screens.WaitingAction.OPEN, first.action);
            nonEmpty(first.button);
        }

        // Payment step.
        if (sellsBookings) {
            Screens.PayModel pay = Screens.pay(u, TestKit.booking(u), payments, "demo");
            expectFilled(pay, "pay");
            assertEquals(Features.demoCopy(u).get("booked"), pay.demoNote);
            assertFalse(pay.paid);
            assertEquals(Features.formatMoney(u.payment.price, u.payment.currency), pay.amount);
            assertEquals("Pay " + pay.amount, pay.button);
            assertEquals(Features.payCopy(u).get("test"), pay.testNotice);
            assertEquals(Features.payCopy(u).get("paid"), Screens.pay(u, TestKit.booking(u, "booked", "paid"), payments, null).status);
        }

        // Shop: every product with its price, the order button with the total; fundraising says Give.
        if (sellsProducts) {
            List<Product> products = Screens.catalogProducts(u);
            assertFalse(products.isEmpty());
            Screens.ShopModel shop = Screens.shop(u, payments, products);
            expectFilled(shop, "shop");
            assertEquals(products.size(), shop.items.size());
            assertEquals(Features.shopCopy(u).get("buy"), shop.buy);
            assertEquals(Features.formatMoney(products.get(0).price, products.get(0).currency), shop.items.get(0).price);
            assertEquals(shop.buy + " · " + Features.formatMoney(products.get(0).price * 2, products.get(0).currency),
                shop.orderButton(products.get(0).price, products.get(0).currency, 2));
            assertEquals(Features.payCopy(u).get("test"), shop.testNotice);
        }

        // The meeting: the shop button for use cases that sell, the SDK options from the join answer.
        Screens.VisitModel visit = Screens.visit(u, payments);
        expectFilled(visit, "visit");
        nonEmpty(visit.title, visit.leave);
        assertEquals(sellsProducts, visit.shopButton != null);
        Conference.MeetHourOptions options = Conference.meetHourOptions(TestKit.joinFor(u));
        for (String flag : Conference.IGNORED_FLAGS) assertFalse(flag, options.featureFlags.containsKey(flag));
        for (String flag : options.featureFlags.keySet()) assertTrue(flag, Conference.KNOWN_FLAGS.contains(flag));
        assertEquals(false, options.featureFlags.get("welcomepage.enabled"));
        assertEquals(!off(u.conferenceConfig.opt("prejoinPageEnabled")), options.prejoinPageEnabled);
        assertEquals(options.prejoinPageEnabled, options.featureFlags.get("prejoinpage.enabled"));
        assertEquals("MHR261231001", options.room);
        assertEquals("https://meethour.io", options.serverUrl);
        assertEquals("eyJ.test.sig", options.token);
        assertEquals("k3Q9xT2mPa", options.pcode);
        assertEquals("Jordan Reyes", options.displayName);

        // Host dashboard: plan badge, Observe silently, orders, adding sessions, "Scheduled on Meet Hour".
        Screens.HostModel host = Screens.host(u, payments, "live");
        expectFilled(host, "host");
        assertEquals(Features.demoCopy(u).get("scheduled"), host.scheduled(true));
        assertNull(host.scheduled(false));
        assertNull(Screens.host(u, payments, "demo").scheduled(true));
        nonEmpty(host.title, host.upcomingTitle, host.join);
        assertEquals("webinar".equals(u.plan) ? Features.planCopy(u).get("webinar") : null, host.planBadge);
        assertEquals(u.observer, host.observeButton != null);
        assertEquals(sellsProducts, host.orders != null);
        assertEquals(u.isGroupOrWebinar(), host.canAdd);
        if (sellsBookings) {
            Booking b = TestKit.booking(u);
            assertEquals("Jordan Reyes (" + Features.payCopy(u).get("unpaid") + ")", host.guestLine(b.name, b.paymentStatus));
        }

        // Silent observer: read-only, muted, and the demo notice.
        if (u.observer) {
            List<String> ghost = Arrays.asList("closedcaptions", "filmstrip", "fullscreen", "hangup", "horizontalstrip", "stage", "stageview", "tileview", "videoquality");
            Join join = Join.from(Json.of("domain", "meethour.io", "meetingId", "MHR261231001", "jwt", "eyJ.test.sig", "passcode", "",
                "displayName", "Quality reviewer (observer)", "role", "observer", "demo", true, "observerVisible", true,
                "conference", Json.of("toolbar", Json.array(ghost), "config", new JSONObject(), "featureFlags", Json.of("invite.enabled", true))));
            Screens.ObserveModel obs = Screens.observe(u, join);
            expectFilled(obs, "observe");
            assertEquals(Features.observerCopy(u).get("title"), obs.title);
            assertEquals(Features.observerCopy(u).get("visible"), obs.notice);
            for (String flag : Conference.OBSERVER_OFF) assertEquals(flag, false, obs.options.featureFlags.get(flag));
            assertEquals(Boolean.TRUE, obs.options.audioMuted);
            assertEquals(Boolean.TRUE, obs.options.videoMuted);
            assertTrue(obs.options.disableInviteFunctions);
            assertNotNull(obs.loading);
        }
    }
}
