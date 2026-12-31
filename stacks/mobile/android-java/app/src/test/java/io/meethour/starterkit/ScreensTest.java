// The real screens (Robolectric), for every use case in light and dark, against an in-memory kit server: home (texts,
// shop, credit line), booking by flow (slots / timetable / queue) to the payment step or the waiting room, paying (test
// payments), the waiting room, opening the meeting (the Meet Hour SDK's screen with the kit's bar), the host dashboard
// (plan badge, orders, Observe silently, Start) and buying in the shop.
package io.meethour.starterkit;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.drawable.ColorDrawable;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.TextView;

import androidx.test.core.app.ApplicationProvider;

import io.meethour.starterkit.kit.Features;
import io.meethour.starterkit.kit.Kit;
import io.meethour.starterkit.kit.Screens;
import io.meethour.starterkit.kit.Tokens;
import io.meethour.starterkit.kit.UseCase;
import io.meethour.starterkit.meeting.KitMeetingActivity;
import io.meethour.starterkit.ui.BookActivity;
import io.meethour.starterkit.ui.HomeActivity;
import io.meethour.starterkit.ui.HostActivity;
import io.meethour.starterkit.ui.PayActivity;
import io.meethour.starterkit.ui.VisitActivity;
import io.meethour.starterkit.ui.WaitingActivity;

import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.ParameterizedRobolectricTestRunner;
import org.robolectric.Robolectric;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;

@RunWith(ParameterizedRobolectricTestRunner.class)
@Config(sdk = 34)
public class ScreensTest {
    @ParameterizedRobolectricTestRunner.Parameters(name = "{0} {1}")
    public static Collection<Object[]> params() {
        List<Object[]> out = new ArrayList<>();
        for (String useCase : TestKit.useCases()) for (String scheme : new String[] {"light", "dark"}) out.add(new Object[] {useCase, scheme});
        return out;
    }

    private final String useCaseKey;
    private final boolean dark;
    private KitApp app;
    private Kit kit;
    private FakeKitServer server;

    public ScreensTest(String useCaseKey, String scheme) {
        this.useCaseKey = useCaseKey;
        this.dark = scheme.equals("dark");
    }

    @Before
    public void setUp() {
        RuntimeEnvironment.setQualifiers(dark ? "+night" : "+notnight");
        Async.runDirectly();
        app = (KitApp) ApplicationProvider.getApplicationContext();
        app.getSharedPreferences("io.meethour.starterkit", Context.MODE_PRIVATE).edit().clear().commit();
        app.loadPhotos = false;
        kit = TestKit.kitFor("clinic", useCaseKey);
        server = new FakeKitServer(kit);
        app.setTransport(server);
        app.showKit(kit, "demo", true, server.payments);
    }

    // ---- Helpers ----------------------------------------------------------------------------------------------------

    private static void idle() {
        shadowOf(Looper.getMainLooper()).idle();
    }

    private static <A extends Activity> A launch(Class<A> cls, String... extras) {
        Intent i = new Intent(ApplicationProvider.getApplicationContext(), cls);
        for (int k = 0; k + 1 < extras.length; k += 2) i.putExtra(extras[k], extras[k + 1]);
        A a = Robolectric.buildActivity(cls, i).setup().get();
        idle();
        return a;
    }

    private static View root(Activity a) {
        return a.getWindow().getDecorView();
    }

    private static void texts(View v, List<String> out) {
        if (v.getVisibility() != View.VISIBLE) return;
        if (v instanceof TextView) out.add(((TextView) v).getText().toString());
        if (v instanceof ViewGroup) for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) texts(((ViewGroup) v).getChildAt(i), out);
    }

    private static List<String> texts(Activity a) {
        List<String> out = new ArrayList<>();
        texts(root(a), out);
        return out;
    }

    private static boolean shows(Activity a, String text) {
        for (String t : texts(a)) if (t.contains(text)) return true;
        return false;
    }

    private static void assertShows(Activity a, String text) {
        assertTrue("screen " + a.getClass().getSimpleName() + " should show \"" + text + "\" but shows " + texts(a), shows(a, text));
    }

    private static View byDescription(View v, String description) {
        if (v.getVisibility() != View.VISIBLE) return null;
        CharSequence d = v.getContentDescription();
        if (d != null && d.toString().equals(description)) return v;
        if (v instanceof ViewGroup) {
            for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) {
                View found = byDescription(((ViewGroup) v).getChildAt(i), description);
                if (found != null) return found;
            }
        }
        return null;
    }

    private static View tagged(Activity a, String tag) {
        return root(a).findViewWithTag(tag);
    }

    private static void type(Activity a, String label, String text) {
        View field = byDescription(root(a), label);
        assertNotNull("field " + label, field);
        ((EditText) field).setText(text);
    }

    private static void click(View v) {
        assertNotNull(v);
        v.performClick();
        idle();
    }

    private static Intent next(Activity a) {
        return shadowOf(a).getNextStartedActivity();
    }

    private void assertBackground(Activity a) {
        Tokens tk = Tokens.of(kit.theme, dark);
        View content = ((ViewGroup) a.findViewById(android.R.id.content)).getChildAt(0);
        assertTrue(content.getBackground() instanceof ColorDrawable);
        assertEquals(Tokens.argb(tk.bg), ((ColorDrawable) content.getBackground()).getColor());
    }

    // ---- The flow ---------------------------------------------------------------------------------------------------

    @Test
    public void screens() {
        UseCase u = kit.useCase;
        Features.KitPayments payments = app.payments();
        boolean sellsBookings = Features.sellsBookings(payments);
        boolean sellsProducts = Features.sellsProducts(payments);

        // Home: the theme's texts, the call to action, the shop, the credit line (none for white-label).
        HomeActivity home = launch(HomeActivity.class);
        assertBackground(home);
        Screens.HomeModel hm = Screens.home(kit, payments);
        assertShows(home, kit.theme.text1);
        assertShows(home, hm.cta);
        assertShows(home, "Demo mode");
        TextView credit = (TextView) tagged(home, "credit");
        assertEquals(!u.whiteLabel, credit.getText().toString().contains("Meet Hour"));
        assertEquals(sellsProducts, tagged(home, "shop") != null);

        String bookingId = null;
        String token = null;
        if (Kit.hasBooking(u)) {
            // Booking by flow.
            BookActivity book = launch(BookActivity.class);
            assertBackground(book);
            Screens.BookModel bm = Screens.book(u);
            assertShows(book, bm.title);
            if (UseCase.ONE_TO_ONE.equals(u.flow)) {
                ViewGroup times = (ViewGroup) byDescription(root(book), "Time");
                assertNotNull("time chips", times);
                assertFalse("the taken slot is not tappable", times.getChildAt(0).isClickable());
                click(times.getChildAt(1));
            } else if (u.isGroupOrWebinar()) {
                assertShows(book, "Morning " + u.noun);
                assertShows(book, Screens.seatsLabel(u, 0));
            } else {
                assertFalse(shows(book, "Choose a time"));
            }
            type(book, bm.name, "Jordan Reyes");
            type(book, bm.email, "jordan@example.com");
            click(tagged(book, "submit"));
            Intent after = next(book);
            assertNotNull("booking goes on", after);
            assertEquals((sellsBookings ? PayActivity.class : WaitingActivity.class).getName(), after.getComponent().getClassName());
            bookingId = after.getStringExtra("id");
            token = after.getStringExtra("t");
            assertEquals(token, app.store.bookingToken(bookingId));

            // Payment step (test payments): unpaid, pay, paid, continue to the waiting room.
            if (sellsBookings) {
                PayActivity pay = launch(PayActivity.class, "id", bookingId, "t", token);
                Screens.PayModel pm = Screens.pay(u, server.bookingsAsModel(bookingId), payments, "demo");
                assertEquals(pm.status, ((TextView) tagged(pay, "payStatus")).getText().toString());
                assertShows(pay, pm.testNotice);
                assertShows(pay, pm.amount);
                click(tagged(pay, "pay"));
                assertEquals(Features.payCopy(u).get("paid"), ((TextView) tagged(pay, "payStatus")).getText().toString());
                click(tagged(pay, "continue"));
                assertEquals(WaitingActivity.class.getName(), next(pay).getComponent().getClassName());
            }

            // Waiting room: the use case's texts and the demo note.
            WaitingActivity waiting = launch(WaitingActivity.class, "id", bookingId, "t", token);
            assertBackground(waiting);
            assertNotNull("demo note", tagged(waiting, "demoNote"));
            View action = tagged(waiting, "action");
            if (!u.admit) {
                click(action);
                assertEquals(VisitActivity.class.getName(), next(waiting).getComponent().getClassName());
            } else if (UseCase.QUEUE.equals(u.flow)) {
                assertNull("queue: wait to be let in", action);
            } else {
                click(action); // check in
                assertNull(tagged(waiting, "action"));
            }
        }

        // The meeting: the Meet Hour SDK's screen with the kit's bar.
        if (bookingId != null && !u.admit) {
            VisitActivity visit = launch(VisitActivity.class, "id", bookingId, "t", token);
            Intent meeting = next(visit);
            assertNotNull("the meeting opens", meeting);
            assertEquals(KitMeetingActivity.class.getName(), meeting.getComponent().getClassName());
            assertEquals("go.meethour.io.CONFERENCE", meeting.getAction());
            assertTrue(meeting.hasExtra("MeetHourConferenceOptions"));
            Screens.VisitModel vm = Screens.visit(u, payments);
            assertEquals(vm.title, meeting.getStringExtra("kit.title"));
            assertEquals(vm.shopButton, meeting.getStringExtra("kit.shop"));
        }

        // Host dashboard: sign in, plan badge, orders, Observe silently, Start.
        HostActivity signIn = launch(HostActivity.class);
        assertShows(signIn, "In demo mode it is \"demo\"");
        click(tagged(signIn, "signIn"));
        assertEquals("demo", app.store.hostCode());
        HostActivity host = launch(HostActivity.class);
        assertBackground(host);
        Screens.HostModel h = Screens.host(u, payments, "demo");
        assertShows(host, h.upcomingTitle);
        assertEquals(h.planBadge != null, tagged(host, "planBadge") != null);
        assertEquals(sellsProducts, tagged(host, "orders") != null);
        assertEquals(u.observer, tagged(host, "observe-s_1") != null);
        click(tagged(host, "start-s_1"));
        assertEquals("io.meethour.starterkit.ui.HostSessionActivity", next(host).getComponent().getClassName());
        if (u.observer) {
            click(tagged(host, "observe-s_1"));
            Intent obs = next(host);
            assertEquals("1", obs.getStringExtra("observe"));
        }
        if (bookingId != null && u.admit) {
            View admit = tagged(host, "admit-" + bookingId);
            assertNotNull("the waiting guest can be let in", admit);
            click(admit);
            assertEquals("admitted", server.bookings.get(bookingId).optString("status"));
        }

        // The shop: buy the first product with test payments.
        if (sellsProducts) {
            HomeActivity shop = launch(HomeActivity.class);
            UseCase.CatalogProduct p = u.products.get(0);
            click(byDescription(root(shop), Features.shopCopy(u).get("buy") + ": " + p.name));
            Screens.ShopModel sm = Screens.shop(u, payments, Screens.catalogProducts(u));
            type(shop, sm.nameLabel, "Jordan Reyes");
            type(shop, sm.emailLabel, "jordan@example.com");
            click(tagged(shop, "buy-" + p.id));
            assertShows(shop, sm.ordered);
            assertShows(shop, sm.ordersTitle);
            assertShows(shop, sm.paid);
            assertEquals(1, app.store.orders().size());
        }
    }
}
