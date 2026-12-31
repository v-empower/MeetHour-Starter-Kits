// Every theme (22 + My brand) on the real home and booking screens (Robolectric), light and dark: the theme's texts,
// its background and button colours, and the app name.
package io.meethour.starterkit;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.content.Context;
import android.content.Intent;
import android.graphics.drawable.ColorDrawable;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.TextView;

import androidx.test.core.app.ApplicationProvider;

import io.meethour.starterkit.kit.Kit;
import io.meethour.starterkit.kit.Screens;
import io.meethour.starterkit.kit.Tokens;
import io.meethour.starterkit.ui.BookActivity;
import io.meethour.starterkit.ui.HomeActivity;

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
public class ThemeScreensTest {
    @ParameterizedRobolectricTestRunner.Parameters(name = "{0} {1}")
    public static Collection<Object[]> params() {
        List<Object[]> out = new ArrayList<>();
        for (String theme : TestKit.themes()) for (String scheme : new String[] {"light", "dark"}) out.add(new Object[] {theme, scheme});
        return out;
    }

    private final String themeKey;
    private final boolean dark;
    private KitApp app;
    private Kit kit;

    public ThemeScreensTest(String themeKey, String scheme) {
        this.themeKey = themeKey;
        this.dark = scheme.equals("dark");
    }

    @Before
    public void setUp() {
        RuntimeEnvironment.setQualifiers(dark ? "+night" : "+notnight");
        Async.runDirectly();
        app = (KitApp) ApplicationProvider.getApplicationContext();
        app.getSharedPreferences("io.meethour.starterkit", Context.MODE_PRIVATE).edit().clear().commit();
        app.loadPhotos = false;
        kit = TestKit.kitFor(themeKey, "classroom");
        FakeKitServer server = new FakeKitServer(kit);
        app.setTransport(server);
        app.showKit(kit, "demo", true, server.payments);
    }

    private static void collect(View v, List<View> out) {
        out.add(v);
        if (v instanceof ViewGroup) for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) collect(((ViewGroup) v).getChildAt(i), out);
    }

    private static List<View> views(android.app.Activity a) {
        List<View> out = new ArrayList<>();
        collect(a.getWindow().getDecorView(), out);
        return out;
    }

    @Test
    public void homeAndBookingWearTheTheme() {
        Tokens tk = Tokens.of(kit.theme, dark);
        HomeActivity home = Robolectric.buildActivity(HomeActivity.class, new Intent(app, HomeActivity.class)).setup().get();
        shadowOf(Looper.getMainLooper()).idle();
        Screens.HomeModel m = Screens.home(kit, app.payments());
        boolean title = false, kicker = false, footer = false;
        for (View v : views(home)) {
            if (!(v instanceof TextView)) continue;
            String text = ((TextView) v).getText().toString();
            if (text.equals(m.title)) title = true;
            if (text.equals(m.kicker)) {
                kicker = true;
                assertEquals(Tokens.argb(tk.kicker), ((TextView) v).getCurrentTextColor());
            }
            if (text.contains("© ") && text.contains(kit.appName)) footer = true;
        }
        assertTrue("hero title", title);
        assertTrue("kicker", kicker);
        assertTrue("footer with the app name", footer);
        if (themeKey.equals("my-brand")) assertEquals("Acme Health", kit.appName);

        BookActivity book = Robolectric.buildActivity(BookActivity.class, new Intent(app, BookActivity.class)).setup().get();
        shadowOf(Looper.getMainLooper()).idle();
        View content = ((ViewGroup) book.findViewById(android.R.id.content)).getChildAt(0);
        assertEquals(Tokens.argb(tk.bg), ((ColorDrawable) content.getBackground()).getColor());
        boolean primaryButton = false;
        for (View v : views(book)) {
            if (v instanceof Button && "submit".equals(v.getTag())) {
                primaryButton = true;
                assertEquals(Tokens.argb(tk.onPrimary), ((Button) v).getCurrentTextColor());
            }
        }
        assertTrue("the submit button", primaryButton);
    }
}
