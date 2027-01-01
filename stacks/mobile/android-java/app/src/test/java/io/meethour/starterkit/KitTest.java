// The kit itself: theme and use case from kit.config.json (my-brand included), the kit server's answer winning over the
// bundled copy, text filling, times, and the theme tokens matching the React Native app's (the reference) exactly.
package io.meethour.starterkit;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import io.meethour.starterkit.kit.Catalog;
import io.meethour.starterkit.kit.Fill;
import io.meethour.starterkit.kit.Json;
import io.meethour.starterkit.kit.Kit;
import io.meethour.starterkit.kit.KitConfig;
import io.meethour.starterkit.kit.Theme;
import io.meethour.starterkit.kit.Tokens;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

import java.lang.reflect.Field;
import java.util.Calendar;
import java.util.Date;
import java.util.List;
import java.util.TimeZone;

public class KitTest {
    private final Catalog catalog = TestKit.catalog();

    @Test
    public void catalogHas22ThemesAnd18UseCases() {
        assertEquals(22, catalog.themes.size());
        assertEquals(18, catalog.useCases.size());
        assertEquals(23, TestKit.themes().size());
    }

    @Test
    public void resolvesThemeUseCaseAndName() {
        assertEquals("telehealth", Kit.resolve(catalog, KitConfig.parse("{\"theme\":\"clinic\",\"useCase\":\"telehealth\"}")).useCase.key);
        assertEquals("paid-sessions", Kit.resolve(catalog, KitConfig.parse("{\"theme\":\"yoga\"}")).useCase.key);
        assertEquals("clinic", Kit.resolve(catalog, KitConfig.parse("{\"theme\":\"nope\"}")).theme.key);
        assertEquals("Bright Smiles", Kit.resolve(catalog, KitConfig.parse("{\"theme\":\"dental\",\"appName\":\"Bright Smiles\"}")).appName);
        Kit k = Kit.resolve(catalog, KitConfig.parse("{\"theme\":\"clinic\",\"useCase\":\"telehealth\",\"stacks\":{},\"apiPort\":3270}"));
        assertEquals("Clinic", k.appName);
        assertEquals(Integer.valueOf(3270), KitConfig.parse("{\"apiPort\":3270}").apiPort);
        assertNull(KitConfig.parse("not json").theme);
        assertEquals("telehealth", Kit.resolve(catalog, KitConfig.parse("{\"useCase\":\"nope\"}")).useCase.key);
    }

    @Test
    public void myBrandIsTheBrandOverTheCorporateTheme() {
        Kit k = TestKit.kitFor("my-brand", "telehealth");
        Theme corporate = catalog.theme("corporate");
        assertEquals("my-brand", k.theme.key);
        assertEquals("Acme Health", k.theme.name);
        assertEquals("Acme Health", k.appName);
        assertEquals("#1f6feb", k.theme.primary);
        assertEquals("#f59e0b", k.theme.accent);
        // Colours the brand leaves out come from the corporate theme, and so do the texts.
        assertEquals(corporate.dark, k.theme.dark);
        assertEquals(corporate.text1, k.theme.text1);
        JSONObject brand = Json.of("name", "Acme", "colors", Json.of("primary", "", "accent", "#000000"), "texts", Json.of("text1", "Hello"));
        Kit k2 = Kit.resolve(catalog, KitConfig.of("my-brand", "classroom", brand));
        assertEquals(corporate.primary, k2.theme.primary);
        assertEquals("Hello", k2.theme.text1);
        // my-brand without a brand object: the default theme.
        assertEquals("clinic", Kit.resolve(catalog, KitConfig.of("my-brand", null, null)).theme.key);
    }

    @Test
    public void theKitServerWins() throws Exception {
        JSONObject config = Json.of("mode", "demo", "appName", "Studio Kit", "theme", catalog.theme("yoga").raw,
            "useCase", catalog.useCases.get("classroom").raw);
        Kit k = Kit.fromServer(config);
        assertNotNull(k);
        assertEquals("yoga", k.theme.key);
        assertEquals("classroom", k.useCase.key);
        assertEquals("Studio Kit", k.appName);
        assertNull(Kit.fromServer(Json.of("theme", Json.of("key", "x"))));
        assertNull(Kit.fromServer(new JSONObject()));
    }

    @Test
    public void photosComeFromTheKitServer() {
        Theme clinic = catalog.theme("clinic");
        assertEquals("http://10.0.2.2:3270/themes/clinic.jpg", Kit.photoUrl(clinic, "http://10.0.2.2:3270/"));
        Theme custom = Theme.from(Json.of("key", "my-brand", "photo", "https://cdn.example.com/a.jpg"));
        assertEquals("https://cdn.example.com/a.jpg", Kit.photoUrl(custom, "http://10.0.2.2:3270"));
        assertNull(Kit.photoUrl(Theme.from(new JSONObject()), "http://x"));
    }

    @Test
    public void hasBookingFollowsTheFlowAndPages() {
        assertTrue(Kit.hasBooking(catalog.useCases.get("support")));
        assertTrue(Kit.hasBooking(catalog.useCases.get("telehealth")));
    }

    @Test
    public void fillsTexts() {
        Fill.Filler f = Fill.filler(catalog.useCases.get("telehealth"));
        assertEquals("Book a visit", Fill.fillWith("book a {noun}", java.util.Collections.singletonMap("noun", "visit")));
        String filled = f.f("{noun} with the {host}");
        assertTrue(filled.length() > 0 && Character.isUpperCase(filled.charAt(0)));
        assertTrue(!filled.contains("{"));
        assertEquals("3 seats left", f.f("{count} seats left", "count", "3"));
        assertEquals("Keep {unknown}", f.f("keep {unknown}"));
        assertEquals("Costs $5", Fill.fillWith("costs {p}", java.util.Collections.singletonMap("p", "$5")));
        assertEquals("", Fill.fillWith(null, java.util.Collections.<String, String>emptyMap()));
    }

    @Test
    public void times() {
        Date d = Fill.parseIso("2026-12-30T10:00:00Z");
        assertNotNull(d);
        assertEquals(d, Fill.parseIso("2026-12-30T10:00:00.000Z"));
        assertEquals(d, Fill.parseIso("2026-12-30T11:00:00+01:00"));
        assertEquals(d, Fill.parseIso("2026-12-30T10:00:00.000000Z"));
        assertNull(Fill.parseIso("soon"));
        assertNull(Fill.parseIso(null));
        assertEquals("Wed 30 Dec, 10:00", Fill.formatTime("2026-12-30T10:00:00Z", TimeZone.getTimeZone("UTC")));
        assertEquals("", Fill.formatTime("nope"));
        assertEquals("2026-12-30T10:00:00.000Z", Fill.toIso(d));

        Calendar friday = Calendar.getInstance();
        friday.set(2027, Calendar.JANUARY, 1, 15, 30);
        List<Calendar> days = Fill.nextWeekdays(3, friday);
        assertEquals("2027-01-01", Fill.ymd(days.get(0)));
        assertEquals("2027-01-04", Fill.ymd(days.get(1)));
        assertEquals("2027-01-05", Fill.ymd(days.get(2)));
        assertEquals("2027-01-02", Fill.ymd(Fill.nextDays(2, friday).get(1)));
    }

    /** The tokens of every theme are the React Native app's, colour for colour (fixture from its src/theme.ts). */
    @Test
    public void tokensMatchTheReactNativeApp() throws Exception {
        JSONArray cases = new JSONArray(TestKit.read("rn-theme-tokens.json"));
        assertEquals(24, cases.length());
        for (int i = 0; i < cases.length(); i++) {
            JSONObject c = cases.getJSONObject(i);
            Theme theme = Theme.from(Json.of("key", c.getString("key"), "colors", c.getJSONObject("colors")));
            for (String scheme : new String[] {"light", "dark"}) {
                Tokens tk = Tokens.of(theme, scheme.equals("dark"));
                JSONObject expected = c.getJSONObject(scheme);
                for (java.util.Iterator<String> it = expected.keys(); it.hasNext(); ) {
                    String name = it.next();
                    Field f = Tokens.class.getField(name);
                    assertEquals(c.getString("key") + " " + scheme + " " + name, expected.getString(name).toLowerCase(), ((String) f.get(tk)).toLowerCase());
                }
            }
            JSONArray hero = c.getJSONArray("hero");
            String[] mine = Tokens.heroGradient(theme);
            for (int h = 0; h < 3; h++) assertEquals(c.getString("key") + " hero", hero.getString(h).toLowerCase(), mine[h]);
        }
    }

    @Test
    public void colourMaths() {
        assertEquals(21.0, Tokens.contrast("#000000", "#ffffff"), 0.01);
        assertEquals("#808080", Tokens.mix("#000000", "#ffffff", 0.5));
        assertEquals("#aabbcc", Tokens.rgbToHex(0xaa, 0xbb, 0xcc));
        int[] rgb = Tokens.hexToRgb("#abc");
        assertEquals(0xaa, rgb[0]);
        assertEquals(0xbb, rgb[1]);
        assertEquals(0xcc, rgb[2]);
        assertEquals(0xff1f6feb, Tokens.argb("#1f6feb"));
        assertEquals(0x801f6feb, Tokens.argb("#1f6feb", 0.5));
        assertTrue(Tokens.contrast(Tokens.readableOn("#ffe4e6", "#ffffff", 4.5), "#ffffff") >= 4.5);
    }
}
