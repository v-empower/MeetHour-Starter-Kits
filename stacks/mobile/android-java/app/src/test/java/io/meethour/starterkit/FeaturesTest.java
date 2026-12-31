// The join answer → Meet Hour SDK options (only flags the SDK acts on; never chat / raise-hand / captions), and the use
// case features of kit API 1.1: payments, money, the shop, plans, the demo texts.
package io.meethour.starterkit;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import io.meethour.starterkit.api.Models.Join;
import io.meethour.starterkit.kit.Conference;
import io.meethour.starterkit.kit.Features;
import io.meethour.starterkit.kit.Json;
import io.meethour.starterkit.kit.UseCase;

import org.json.JSONObject;
import org.junit.Test;

import java.util.Arrays;
import java.util.Locale;
import java.util.Map;

public class FeaturesTest {
    private static Join join(Object... conference) {
        return Join.from(Json.of("domain", "meethour.io", "meetingId", "MHR1", "jwt", "eyJ", "passcode", "pc", "displayName", "Jordan",
            "role", "guest", "demo", true, "expiresAt", "2026-12-30T10:10:00Z", "conference", Json.of(conference)));
    }

    // ---- Conference options ---------------------------------------------------------------------------------------

    @Test
    public void passesOnlyFlagsTheSdkActsOn() {
        Join j = join("toolbar", Json.array(Arrays.asList("microphone", "camera", "chat")), "config", new JSONObject(),
            "featureFlags", Json.of("chat.enabled", true, "raise-hand.enabled", false, "close-captions.enabled", true,
                "recording.enabled", "true", "tile-view.enabled", 0, "bad key!", true, "invite.enabled", "maybe"));
        Map<String, Boolean> flags = Conference.featureFlags(j);
        for (String ignored : Conference.IGNORED_FLAGS) assertFalse(ignored, flags.containsKey(ignored));
        assertEquals(true, flags.get("recording.enabled"));
        assertEquals(false, flags.get("tile-view.enabled"));
        assertFalse(flags.containsKey("bad key!"));
        // Not a boolean from the server: worked out from the toolbar instead.
        assertEquals(false, flags.get("invite.enabled"));
        assertEquals(false, flags.get("live-streaming.enabled"));
        assertEquals(true, flags.get("toolbox.enabled"));
        assertEquals(true, flags.get("prejoinpage.enabled"));
        assertEquals(false, flags.get("welcomepage.enabled"));
        for (String key : flags.keySet()) assertTrue(key, Conference.KNOWN_FLAGS.contains(key));
    }

    @Test
    public void prejoinFollowsConfigSettings() {
        assertTrue(Conference.prejoinEnabled(join("config", new JSONObject())));
        assertFalse(Conference.prejoinEnabled(join("config", Json.of("prejoinPageEnabled", false))));
        assertFalse(Conference.prejoinEnabled(join("config", Json.of("prejoinPageEnabled", "false"))));
        assertFalse(Conference.prejoinEnabled(join("config", Json.of("prejoinPageEnabled", 0))));
        Conference.MeetHourOptions o = Conference.meetHourOptions(join("config", Json.of("prejoinPageEnabled", false)));
        assertFalse(o.prejoinPageEnabled);
        assertEquals(false, o.featureFlags.get("prejoinpage.enabled"));
    }

    @Test
    public void optionsFromTheJoinAnswer() {
        Conference.MeetHourOptions o = Conference.meetHourOptions(join("toolbar", Json.array(Arrays.asList("invite", "hangup"))));
        assertEquals("MHR1", o.room);
        assertEquals("https://meethour.io", o.serverUrl);
        assertEquals("eyJ", o.token);
        assertEquals("pc", o.pcode);
        assertEquals("Jordan", o.displayName);
        assertNull(o.email);
        assertNull(o.audioMuted);
        // The host's toolbar has invite: invite functions on.
        assertFalse(o.disableInviteFunctions);
        assertTrue(Conference.meetHourOptions(join()).disableInviteFunctions);
        assertEquals("https://meet.example.com", Conference.serverUrl("https://meet.example.com/"));
        assertEquals("https://meethour.io", Conference.serverUrl(""));
        assertEquals(io.meethour.starterkit.kit.Fill.parseIso("2026-12-30T10:10:00Z"), Conference.demoEndsAt(join()));
        assertNull(Conference.demoEndsAt(Join.from(Json.of("demo", false, "expiresAt", "2026-12-30T10:10:00Z"))));
    }

    @Test
    public void theObserverIsReadOnlyAndMuted() {
        Join j = Join.from(Json.of("meetingId", "MHR1", "role", "observer", "domain", "meethour.io",
            "conference", Json.of("toolbar", Json.array(Arrays.asList("tileview", "hangup")), "featureFlags",
                Json.of("invite.enabled", true, "recording.enabled", true, "live-streaming.enabled", true))));
        Conference.MeetHourOptions o = Conference.meetHourOptions(j);
        for (String flag : Conference.OBSERVER_OFF) assertEquals(flag, false, o.featureFlags.get(flag));
        assertEquals(Boolean.TRUE, o.audioMuted);
        assertEquals(Boolean.TRUE, o.videoMuted);
        assertTrue(o.disableInviteFunctions);
    }

    // ---- Payments and money ---------------------------------------------------------------------------------------

    @Test
    public void paymentsFromTheServerElseFromTheUseCase() {
        UseCase paid = TestKit.catalog().useCases.get("paid-sessions");
        UseCase plain = TestKit.catalog().useCases.get("telehealth");
        Features.KitPayments guess = Features.resolvePayments(paid, false, null);
        assertNull(guess.provider);
        assertEquals("booking", guess.mode);
        assertEquals(Integer.valueOf(2500), guess.price);
        assertNull(Features.resolvePayments(plain, false, null));
        // The server said null: no payments, whatever the catalog says.
        assertNull(Features.resolvePayments(paid, true, null));
        Features.KitPayments stripe = new Features.KitPayments("stripe", "booking", 4000, "EUR", "Seat");
        assertEquals("stripe", Features.resolvePayments(plain, true, stripe).provider);
        assertNull(Features.resolvePayments(plain, true, new Features.KitPayments("test", "other", null, null, null)));
        assertTrue(Features.sellsBookings(guess));
        assertFalse(Features.sellsProducts(guess));
        assertFalse(Features.isTestPayments(guess));
        assertTrue(Features.isTestPayments(new Features.KitPayments("test", "products", null, "USD", null)));
    }

    @Test
    public void money() {
        assertEquals("$25.00", Features.formatMoney(2500, "usd", Locale.US));
        assertEquals("¥2,500", Features.formatMoney(2500, "JPY", Locale.US));
        assertEquals(3, Features.minorDigits("KWD"));
        assertEquals(0, Features.minorDigits("jpy"));
        assertEquals(2, Features.minorDigits(null));
        assertEquals("12.50 XYZ", Features.formatMoney(1250, "XYZ", Locale.US));
        Features.Price p = Features.bookingPrice(null, null, new Features.KitPayments("test", "booking", 4900, "USD", null));
        assertEquals(4900, p.amount);
        assertEquals(2500, Features.bookingPrice(2500, "EUR", null).amount);
        assertEquals("EUR", Features.bookingPrice(2500, "EUR", null).currency);
        assertNull(Features.bookingPrice(null, null, null));
        Map<String, String> copy = Features.payCopy(TestKit.catalog().useCases.get("paid-sessions"));
        assertEquals("Pay", Features.payLabel(copy, null));
        assertEquals("Pay " + Features.formatMoney(2500, "USD"), Features.payLabel(copy, new Features.Price(2500, "USD")));
    }

    @Test
    public void outcomes() {
        assertEquals(Features.OutcomeKind.PAID, Features.payOutcome("paid", null).kind);
        assertEquals(Features.OutcomeKind.PAID, Features.payOutcome("none", "https://x").kind);
        assertEquals(Features.OutcomeKind.CHECKOUT, Features.payOutcome("unpaid", "https://checkout.stripe.com/x").kind);
        assertEquals(Features.OutcomeKind.PENDING, Features.payOutcome("unpaid", "javascript:alert(1)").kind);
        assertEquals(Features.OutcomeKind.PENDING, Features.payOutcome("unpaid", null).kind);
        assertEquals(Features.OutcomeKind.PAID, Features.orderOutcome("paid", null).kind);
        assertEquals(Features.OutcomeKind.CHECKOUT, Features.orderOutcome("unpaid", "http://localhost/x").kind);
        assertEquals(Features.OutcomeKind.PENDING, Features.orderOutcome("unpaid", "").kind);
    }

    @Test
    public void shopRules() {
        assertEquals(1, Features.clampQuantity(0));
        assertEquals(10, Features.clampQuantity(99));
        assertEquals(6400, Features.orderTotal(3200, 2));
        assertEquals("Please enter your name.", Features.buyerProblem(" ", "a@b.co"));
        assertEquals("Please use a shorter name (60 characters at most).", Features.buyerProblem(new String(new char[61]).replace('\0', 'a'), "a@b.co"));
        assertEquals("Please enter a valid e-mail address.", Features.buyerProblem("Jordan", "nope"));
        assertEquals("", Features.buyerProblem("Jordan", "jordan@example.com"));
    }

    @Test
    public void plansAndDemoTexts() {
        UseCase webinar = TestKit.catalog().useCases.get("webinar");
        UseCase telehealth = TestKit.catalog().useCases.get("telehealth");
        assertEquals(Features.planCopy(webinar).get("webinar"), Features.planBadge(webinar));
        assertNull(Features.planBadge(telehealth));
        assertEquals(Features.demoCopy(telehealth).get("booked"), Features.demoBookedNote(telehealth, "demo"));
        assertNull(Features.demoBookedNote(telehealth, "live"));
        assertNull(Features.demoBookedNote(telehealth, null));
        assertEquals("Scheduled on Meet Hour", Features.scheduledLabel(telehealth, "live", true));
        assertNull(Features.scheduledLabel(telehealth, "live", false));
        assertNull(Features.scheduledLabel(telehealth, "demo", true));
        // Defaults fill the gaps of an older catalog.
        UseCase old = UseCase.from(Json.of("key", "old", "flow", "one_to_one", "copy", new JSONObject(), "session", new JSONObject()));
        assertEquals("Payment", Features.payCopy(old).get("title"));
        assertEquals("Observe silently", Features.observerCopy(old).get("button"));
        assertEquals("Shop", Features.shopCopy(old).get("title"));
    }
}
