package io.meethour.starterkit;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

/** Every theme (the 22 dashboard themes and My brand) with every use case (18): the home page and GET /api/kit/config. */
class ThemeUseCaseMatrixTest extends KitTestBase {

    @Test
    void every_theme_with_every_use_case_renders_the_home_page_and_the_config() {
        List<String> themes = new ArrayList<>();
        for (Object t : list(kit.catalog().get("themes"))) {
            themes.add((String) map(t).get("key"));
        }
        themes.add("my-brand");
        List<String> useCases = new ArrayList<>(map(kit.catalog().get("useCases")).keySet());
        assertThat(themes).hasSize(23);
        assertThat(useCases).hasSize(18);
        env.set("KIT_BRAND_NAME", "Bright Dental");
        env.set("KIT_BRAND_PRIMARY", "#0ea5e9");

        int checked = 0;
        for (String themeKey : themes) {
            for (String useCaseKey : useCases) {
                theme(themeKey);
                useCase(useCaseKey);
                Map<String, Object> t = kit.theme();
                Map<String, Object> u = kit.useCase();
                String what = themeKey + " × " + useCaseKey;

                Res home = page("/");
                assertThat(home.status()).as(what).isEqualTo(200);
                assertThat(home.text()).as(what).contains(e(map(t.get("texts")).get("text1"))).contains(e(kit.fill(map(u.get("copy")).get("cta"))))
                        .contains("<title>" + e(kit.appName()) + "</title>").contains("/themes/" + t.get("photo").toString().replaceFirst("^themes/", ""));
                assertThat(home.text().contains("data-shop")).as(what).isEqualTo(!kit.products().isEmpty());

                Res config = get("/api/kit/config");
                assertThat(config.status()).as(what).isEqualTo(200);
                assertThat(config.at("theme.key")).as(what).isEqualTo(themeKey);
                assertThat(config.at("useCase.key")).as(what).isEqualTo(useCaseKey);
                assertThat((String) config.at("theme.texts.text1")).as(what).isNotEmpty();
                Object payment = u.get("payment");
                assertThat(config.at("payments.mode")).as(what).isEqualTo(payment == null ? null : map(payment).get("mode"));
                checked++;
            }
        }
        assertThat(checked).isEqualTo(23 * 18);
    }
}
