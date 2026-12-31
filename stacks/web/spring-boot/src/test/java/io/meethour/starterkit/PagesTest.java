package io.meethour.starterkit;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;

import io.meethour.starterkit.kit.Json;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.web.util.HtmlUtils;

/** Every page renders with the theme and the use case's texts, for every use case. */
class PagesTest extends KitTestBase {

    static java.util.stream.Stream<String> useCases() throws Exception {
        Map<String, Object> catalog = Json.object(java.nio.file.Files.readString(java.nio.file.Path.of("kit", "catalog.json")));
        return Json.map(catalog.get("useCases")).keySet().stream();
    }

    private static String e(Object text) {
        return HtmlUtils.htmlEscape(String.valueOf(text));
    }

    @ParameterizedTest
    @MethodSource("useCases")
    void every_page_renders_for_each_use_case(String key) {
        useCase(key);
        Map<String, Object> u = kit.useCase();
        Map<String, Object> texts = map(kit.theme().get("texts"));
        Map<String, Object> copy = map(u.get("copy"));
        String flow = (String) u.get("flow");
        String home = page("/").text();
        assertThat(home).contains(e(texts.get("text1"))).contains(e(texts.get("features_title"))).contains(e(texts.get("video_title")))
                .contains("How it works").contains(e(kit.fill(copy.get("cta")))).contains("/themes/clinic.jpg")
                .contains("Demo mode: sample data and a 10-minute test meeting").contains("class=\"feather feather-")
                .contains("/css/kit.css?v=").contains("/js/kit.js?v=");
        Res book = page("/book");
        assertThat(book.status()).isEqualTo(200);
        assertThat(book.text()).contains("<title>Book · Clinic</title>").contains("id=\"book-form\"")
                .contains(e(kit.fill(flow.equals("queue") ? copy.get("cta") : map(copy.get("book")).get("title")))).contains("/js/book.js");
        assertThat(page("/visit/b_abc/waiting?t=x").text()).contains("id=\"waiting\"").contains("id=\"kit-data\"").contains("/js/waiting.js");
        assertThat(page("/visit/b_abc?t=x").text()).contains("Getting your " + map(u.get("session")).get("noun") + " ready…").contains("/js/visit.js");
        Res host = page("/host");
        assertThat(host.text()).contains("<title>Host dashboard · Clinic</title>").contains("id=\"host\"").contains("/js/host.js");
        assertThat(page("/host/session/s_abc").text()).contains("Starting…").contains("\"role\":\"host\"");
        boolean whiteLabel = Boolean.TRUE.equals(u.get("whiteLabel"));
        assertThat(home.contains("Video meetings by <a href=\"https://meethour.io\"")).isEqualTo(!whiteLabel);
    }

    @Test
    void the_home_page_follows_kit_theme() {
        for (String key : new String[] {"education", "events", "fitness", "legal"}) {
            theme(key);
            Map<String, Object> t = kit.theme();
            assertThat(page("/").text()).contains("/themes/" + key + ".jpg").contains(e(map(t.get("texts")).get("text1"))).contains("<title>" + e(t.get("name")) + "</title>");
        }
    }

    @Test
    void the_header_links_follow_the_use_case() {
        assertThat(page("/").text()).contains("href=\"/book\">Book a video visit</a>").contains("href=\"/host\">Clinician</a>")
                .contains("href=\"/book\">Book a video visit →</a>").contains("aria-label=\"Clinic, home\"");
        useCase("webinar");
        assertThat(page("/").text()).contains("href=\"/host\">Organiser</a>");
    }

    @Test
    void the_page_data_carries_the_texts_for_the_scripts() {
        assertThat(page("/host").text()).contains("\"hint\":\"demo\"").contains("\"hostLabel\":\"Clinician\"").contains("\"title\":\"Clinician dashboard\"");
        assertThat(page("/visit/b_1/waiting").text()).contains("\"admit\":true").contains("\"doneText\":");
        assertThat(page("/book").text()).contains("\"flow\":\"one_to_one\"").contains("\"timezone\":\"UTC\"");
        liveMode();
        assertThat(page("/host").text()).contains("\"hint\":null").contains("\"live\":true").doesNotContain("Demo mode: sample data");
    }

    @Test
    void the_page_data_is_safe_inside_a_script_element() throws Exception {
        writeKitConfig(Json.of("theme", "my-brand", "useCase", "telehealth", "appName", "A</script><b>&'",
                "brand", Json.of("colors", Json.of("primary", "</script><b>"))));
        String html = page("/host").text();
        assertThat(html).doesNotContain("</script><b>").contains("A&lt;/script&gt;&lt;b&gt;&amp;&#39;").contains("\\u003C/script\\u003E");
        String data = html.substring(html.indexOf("id=\"kit-data\">") + 14, html.indexOf("</script>", html.indexOf("id=\"kit-data\">")));
        assertThat(Json.tree(data)).isNotNull();
    }

    @Test
    void the_pages_carry_payments_shop_observer_and_plan_for_the_scripts() {
        assertThat(page("/host").text()).contains("\"sells\":false").contains("\"observer\":false").contains("\"planBadge\":null");
        assertThat(page("/").text()).doesNotContain("data-shop");
        assertThat(page("/visit/b_1/waiting").text()).contains("\"payments\":null").contains("\"demoNote\":\"Demo mode: no Meet Hour account is connected");
        assertThat(page("/host").text()).contains("\"scheduledLabel\":\"Scheduled on Meet Hour\"");
        useCase("paid-sessions");
        assertThat(page("/visit/b_1/waiting").text()).contains("\"payments\":{\"provider\":\"test\",\"mode\":\"booking\",\"price\":2500")
                .contains("Test payment: no money is taken.");
        useCase("live-shopping");
        assertThat(page("/").text()).contains("id=\"shop\"").contains("data-shop").contains("\"provider\":\"test\"").contains("feather-shopping-bag");
        assertThat(page("/visit/b_1").text()).contains("\"shop\":{\"copy\":{\"title\":\"Shop\"");
        assertThat(page("/host").text()).contains("\"sells\":true").contains("\"planBadge\":\"Needs the Meet Hour Webinar plan in live mode\"");
        useCase("fundraising");
        assertThat(page("/").text()).contains("feather-heart").contains("\"title\":\"Give\"");
        useCase("quality-review");
        assertThat(page("/host").text()).contains("\"observer\":true").contains("\"observerCopy\":{\"button\":\"Observe silently\"");
        assertThat(page("/host/session/s_1").text()).contains("\"visible\":\"Demo: the observer is visible to others.\"");
    }

    @Test
    void unknown_pages_are_themed_404s() {
        Res r = page("/nowhere");
        assertThat(r.status()).isEqualTo(404);
        assertThat(r.text()).contains("This page could not be found").contains("class=\"brand\"").contains("<title>Not found · Clinic</title>");
        assertThat(page("/visit/bad.id").status()).isEqualTo(404);
    }

    @Test
    void the_theme_photos_and_assets_are_served() {
        Res photo = page("/themes/clinic.jpg");
        assertThat(photo.status()).isEqualTo(200);
        assertThat(photo.raw().getContentType()).startsWith("image/");
        assertThat(page("/css/kit.css").status()).isEqualTo(200);
        assertThat(page("/js/host.js").status()).isEqualTo(200);
    }
}
