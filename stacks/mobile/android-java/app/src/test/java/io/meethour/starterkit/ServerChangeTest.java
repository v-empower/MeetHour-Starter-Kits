// The kit server decides the theme and use case: when it answers with another one (its .env changed, or the app was
// pointed at another kit), the open screens show it, whether they are in front or come back to the front later.
package io.meethour.starterkit;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.content.Context;
import android.content.Intent;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

import androidx.test.core.app.ApplicationProvider;

import io.meethour.starterkit.kit.Kit;
import io.meethour.starterkit.kit.Screens;
import io.meethour.starterkit.ui.HomeActivity;

import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;

import java.util.ArrayList;
import java.util.List;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class ServerChangeTest {
    private KitApp app;

    @Before
    public void setUp() {
        Async.runDirectly();
        app = (KitApp) ApplicationProvider.getApplicationContext();
        app.getSharedPreferences("io.meethour.starterkit", Context.MODE_PRIVATE).edit().clear().commit();
        app.loadPhotos = false;
    }

    private void serve(Kit kit) {
        FakeKitServer server = new FakeKitServer(kit);
        app.setTransport(server);
        app.showKit(kit, "demo", true, server.payments);
    }

    private static void texts(View v, List<String> out) {
        if (v instanceof TextView) out.add(((TextView) v).getText().toString());
        if (v instanceof ViewGroup) for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) texts(((ViewGroup) v).getChildAt(i), out);
    }

    private static boolean shows(HomeActivity a, String text) {
        List<String> out = new ArrayList<>();
        texts(a.getWindow().getDecorView(), out);
        for (String t : out) if (t.contains(text)) return true;
        return false;
    }

    private static String cta(Kit kit) {
        return Screens.home(kit, null).cta;
    }

    @Test
    public void theScreenInFrontFollowsTheServer() {
        Kit telehealth = TestKit.kitFor("clinic", "telehealth");
        Kit webinar = TestKit.kitFor("yoga", "webinar");
        serve(telehealth);
        HomeActivity home = Robolectric.buildActivity(HomeActivity.class, new Intent(app, HomeActivity.class)).setup().get();
        shadowOf(Looper.getMainLooper()).idle();
        assertTrue(shows(home, cta(telehealth)));

        // The kit server now answers with another use case and theme (GET /api/kit/config on the next refresh).
        app.setTransport(new FakeKitServer(webinar));
        app.refreshServer();
        shadowOf(Looper.getMainLooper()).idle();
        assertTrue("the home screen shows the server's new use case", shows(home, cta(webinar)));
        assertTrue(shows(home, webinar.theme.text1));
        assertFalse(shows(home, cta(telehealth)));
    }

    @Test
    public void aScreenComingBackShowsWhatChangedMeanwhile() {
        Kit telehealth = TestKit.kitFor("clinic", "telehealth");
        Kit whiteLabel = TestKit.kitFor("clinic", "white-label");
        serve(telehealth);
        ActivityController<HomeActivity> controller = Robolectric.buildActivity(HomeActivity.class, new Intent(app, HomeActivity.class)).setup();
        shadowOf(Looper.getMainLooper()).idle();
        HomeActivity home = controller.get();
        assertTrue(shows(home, "Video meetings by Meet Hour"));

        controller.pause().stop();
        serve(whiteLabel);
        controller.restart().start().resume();
        shadowOf(Looper.getMainLooper()).idle();
        // White-label: no Meet Hour credit line.
        assertFalse(shows(home, "Video meetings by Meet Hour"));
        assertTrue(shows(home, cta(whiteLabel)));
    }
}
