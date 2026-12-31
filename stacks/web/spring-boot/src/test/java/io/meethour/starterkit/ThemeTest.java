package io.meethour.starterkit;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

import com.fasterxml.jackson.core.type.TypeReference;

import io.meethour.starterkit.kit.Json;
import io.meethour.starterkit.kit.Kit;
import io.meethour.starterkit.kit.KitEnv;
import io.meethour.starterkit.kit.Theme;

import org.junit.jupiter.api.Test;

/** Themes: the 22 dashboard themes, the colour tokens (the same as every other kit stack), My brand, the kit folder's .env. */
class ThemeTest extends KitTestBase {

    private List<Map<String, Object>> themes() {
        return list(kit.catalog().get("themes")).stream().map(KitTestBase::map).toList();
    }

    private Map<String, Object> corporate() {
        return themes().stream().filter(t -> "corporate".equals(t.get("key"))).findFirst().orElseThrow();
    }

    @Test
    void reads_all_22_dashboard_themes() {
        assertThat(themes()).hasSize(22);
        assertThat(kit.theme().get("key")).isEqualTo("clinic");
    }

    @Test
    void keeps_buttons_and_text_readable_in_every_theme_light_and_dark() {
        for (Map<String, Object> t : themes()) {
            Theme.Tokens tokens = Theme.tokens(t);
            assertThat(Theme.contrast(tokens.light().get("--primary"), tokens.light().get("--on-primary"))).as((String) t.get("key")).isGreaterThanOrEqualTo(4.5);
            assertThat(Theme.contrast(tokens.light().get("--text"), tokens.light().get("--bg"))).isGreaterThanOrEqualTo(7);
            assertThat(Theme.contrast(tokens.dark().get("--text"), tokens.dark().get("--bg"))).isGreaterThanOrEqualTo(7);
            assertThat(Theme.contrast(tokens.light().get("--band-text"), tokens.light().get("--band-bg"))).isGreaterThanOrEqualTo(4.5);
            assertThat(Theme.contrast(tokens.light().get("--link"), tokens.light().get("--bg"))).isGreaterThanOrEqualTo(4.5);
        }
    }

    @Test
    void computes_the_same_tokens_as_the_other_kit_stacks() throws IOException {
        // fixtures/theme-tokens.json: the Next.js kit's lib/theme.ts output for the 22 themes.
        Map<String, Map<String, Map<String, String>>> expected;
        try (InputStream in = getClass().getResourceAsStream("/fixtures/theme-tokens.json")) {
            expected = Json.MAPPER.readValue(in, new TypeReference<>() {});
        }
        assertThat(expected).hasSize(22);
        for (Map<String, Object> t : themes()) {
            Theme.Tokens tokens = Theme.tokens(t);
            assertThat(tokens.light()).as(t.get("key") + " light").containsExactlyEntriesOf(expected.get(t.get("key")).get("light"));
            assertThat(tokens.dark()).as(t.get("key") + " dark").containsExactlyEntriesOf(expected.get(t.get("key")).get("dark"));
        }
    }

    @Test
    void colour_maths() {
        assertThat(Theme.hexToRgb("#f80")).containsExactly(255, 136, 0);
        assertThat(Theme.hexToRgb("nothing")).containsExactly(0, 0, 0);
        assertThat(Theme.mix("#000000", "#ffffff", 0.5)).isEqualTo("#808080");
        assertThat(Theme.contrast("#000000", "#ffffff")).isCloseTo(21.0, org.assertj.core.data.Offset.offset(0.001));
        assertThat(Theme.contrast(Theme.readableOn("#ffcc00", "#ffffff", 4.5), "#ffffff")).isGreaterThanOrEqualTo(4.5);
        assertThat(Theme.safe("red;}</style>")).isEqualTo("#000000");
    }

    @Test
    void kit_theme_overrides_kit_config_and_unknown_keys_fall_back_to_clinic() {
        theme("legal");
        assertThat(kit.theme().get("key")).isEqualTo("legal");
        theme("no-such-theme");
        assertThat(kit.theme().get("key")).isEqualTo("clinic");
    }

    @Test
    void use_case_comes_from_kit_use_case_then_kit_config_then_the_theme_default() throws IOException {
        writeKitConfig(Map.of("theme", "education"));
        assertThat(kit.useCase().get("key")).isEqualTo("classroom");
        writeKitConfig(Map.of("theme", "education", "useCase", "webinar"));
        assertThat(kit.useCase().get("key")).isEqualTo("webinar");
        useCase("booking");
        assertThat(kit.useCase().get("key")).isEqualTo("booking");
    }

    @Test
    void my_brand_kits_use_the_brand_over_the_corporate_theme() throws IOException {
        writeKitConfig(Map.of("theme", "my-brand", "useCase", "telehealth", "brand", Map.of("name", "Acme Care", "logo", "https://example.com/logo.png",
                "colors", Map.of("primary", "#7c3aed"), "texts", Map.of("text1", "Care from home", "text2", ""))));
        Map<String, Object> t = kit.theme();
        assertThat(t.get("key")).isEqualTo("my-brand");
        assertThat(map(t.get("colors")).get("primary")).isEqualTo("#7c3aed");
        assertThat((String) map(t.get("colors")).get("dark")).isNotEmpty();
        assertThat(map(t.get("texts")).get("text1")).isEqualTo("Care from home");
        assertThat(map(t.get("texts")).get("text2")).isNotEqualTo("");
        assertThat(kit.appName()).isEqualTo("Acme Care");
    }

    @Test
    void my_brand_from_the_environment_over_the_corporate_theme() {
        theme("my-brand");
        env.set("KIT_BRAND_NAME", "Bright Dental");
        env.set("KIT_BRAND_PRIMARY", " #0EA5E9 ");
        env.set("KIT_BRAND_ACCENT", "#f59e0b");
        env.set("KIT_BRAND_LOGO_URL", "https://example.com/bright.svg");
        Map<String, Object> t = kit.theme();
        assertThat(t.get("key")).isEqualTo("my-brand");
        assertThat(t.get("name")).isEqualTo("Bright Dental");
        assertThat(kit.appName()).isEqualTo("Bright Dental");
        // dark = primary x 0.45 per channel: 0e a5 e9 -> 06 4a 69
        assertThat(map(t.get("colors"))).containsExactlyEntriesOf(Json.of("primary", "#0ea5e9", "primary_hover", "#0ea5e9", "dark", "#064a69",
                "accent", "#f59e0b", "on_primary", "#ffffff"));
        assertThat(t.get("logo")).isEqualTo("https://example.com/bright.svg");
        assertThat(t.get("texts")).isEqualTo(corporate().get("texts"));
        assertThat(t.get("photo")).isEqualTo(corporate().get("photo"));
        assertThat(t.get("featureIcons")).isEqualTo(corporate().get("featureIcons"));
        assertThat(Theme.contrast(Theme.tokens(t).light().get("--primary"), "#ffffff")).isGreaterThanOrEqualTo(4.5);

        Res config = get("/api/kit/config");
        assertThat(config.at("theme.key")).isEqualTo("my-brand");
        assertThat(config.at("theme.name")).isEqualTo("Bright Dental");
        assertThat(config.at("appName")).isEqualTo("Bright Dental");
        assertThat(config.at("theme.colors.dark")).isEqualTo("#064a69");
        assertThat(config.at("theme.logo")).isEqualTo("https://example.com/bright.svg");
        assertThat(config.at("theme.photoUrl")).isEqualTo("http://kit.test/" + corporate().get("photo"));
        assertThat(config.at("brand.name")).isEqualTo("Bright Dental");
        assertThat(config.at("brand.colors.accent")).isEqualTo("#f59e0b");
        Res home = page("/");
        assertThat(home.text()).contains("<img src=\"https://example.com/bright.svg\"").contains("<title>Bright Dental</title>");
    }

    @Test
    void my_brand_env_wins_over_kit_config_brand_which_wins_over_corporate() throws IOException {
        writeKitConfig(Map.of("theme", "my-brand", "useCase", "telehealth", "brand", Map.of("name", "Config Co", "logo", "https://example.com/config.png",
                "colors", Map.of("primary", "#111827", "accent", "#22c55e", "dark", "#030712"), "texts", Map.of("text1", "From the config", "text2", ""))));
        Map<String, Object> t = kit.theme();
        Map<String, Object> colors = map(t.get("colors"));
        assertThat(t.get("name")).isEqualTo("Config Co");
        assertThat(List.of(colors.get("primary"), colors.get("accent"), colors.get("dark"))).containsExactly("#111827", "#22c55e", "#030712");
        assertThat(colors.get("primary_hover")).isEqualTo(map(corporate().get("colors")).get("primary_hover"));
        assertThat(map(t.get("texts")).get("text1")).isEqualTo("From the config");
        assertThat(map(t.get("texts")).get("text2")).isEqualTo(map(corporate().get("texts")).get("text2"));

        // Only six-digit hex colours and https logos count from .env; an empty name leaves the config's.
        env.set("KIT_BRAND_PRIMARY", "#abc");
        env.set("KIT_BRAND_ACCENT", "#7c3aed");
        env.set("KIT_BRAND_LOGO_URL", "http://insecure.example.com/l.png");
        t = kit.theme();
        assertThat(t.get("name")).isEqualTo("Config Co");
        assertThat(map(t.get("colors")).get("primary")).isEqualTo("#111827");
        assertThat(map(t.get("colors")).get("accent")).isEqualTo("#7c3aed");
        assertThat(t.get("logo")).isEqualTo("https://example.com/config.png");

        // A KIT_BRAND_PRIMARY sets all the colours (the config's dark no longer applies).
        env.set("KIT_BRAND_PRIMARY", "#7C3AED");
        env.set("KIT_BRAND_ACCENT", "not-a-colour");
        assertThat(map(kit.theme().get("colors"))).containsExactlyEntriesOf(Json.of("primary", "#7c3aed", "primary_hover", "#7c3aed", "dark", "#381a6b",
                "accent", "#22c55e", "on_primary", "#ffffff"));
        assertThat(Kit.mixDark("#7c3aed")).isEqualTo("#381a6b");
        assertThat(kit.appName()).isEqualTo("Config Co");
        env.set("KIT_BRAND_NAME", "Env Co");
        assertThat(kit.appName()).isEqualTo("Env Co");
    }

    @Test
    void my_brand_without_any_brand_is_the_corporate_look() {
        theme("my-brand");
        Map<String, Object> t = kit.theme();
        assertThat(t.get("key")).isEqualTo("my-brand");
        assertThat(t.get("name")).isEqualTo(corporate().get("name"));
        assertThat(t.get("colors")).isEqualTo(corporate().get("colors"));
        assertThat(t.get("logo")).isNull();
    }

    @Test
    void the_kit_folder_env_is_read_like_docker_compose_reads_it() {
        Map<String, String> parsed = KitEnv.parse(String.join("\n", "# The look", "KIT_THEME=my-brand", "KIT_BRAND_NAME=Bright Dental", "KIT_BRAND_PRIMARY=#0ea5e9",
                "KIT_BRAND_ACCENT=\"#f59e0b\"", "KIT_BRAND_LOGO_URL='https://example.com/l.svg'", "KIT_USE_CASE=", "HOST_ACCESS_CODE=abc # the host code",
                "export KIT_TIMEZONE=Europe/Berlin", "not a setting", "  ", "KIT_JOIN_EARLY_MINUTES = 15"));
        Map<String, Object> expected = Json.of("KIT_THEME", "my-brand", "KIT_BRAND_NAME", "Bright Dental", "KIT_BRAND_PRIMARY", "#0ea5e9",
                "KIT_BRAND_ACCENT", "#f59e0b", "KIT_BRAND_LOGO_URL", "https://example.com/l.svg", "KIT_USE_CASE", "", "HOST_ACCESS_CODE", "abc",
                "KIT_TIMEZONE", "Europe/Berlin", "KIT_JOIN_EARLY_MINUTES", "15");
        assertThat(Map.<String, Object>copyOf(parsed)).isEqualTo(expected);
        assertThat(List.copyOf(parsed.keySet())).containsExactlyElementsOf(expected.keySet());
    }

    @Test
    void the_kit_folder_env_is_used_only_inside_a_kit() throws IOException {
        Path folder = tmp.resolve("kit-folder");
        Files.createDirectories(folder);
        Files.writeString(folder.resolve(".env"), "KIT_TEST_ONLY_VALUE=from the kit folder\n");
        assertThat(KitEnv.loadKitFolder(folder)).isEmpty();
        Files.writeString(folder.resolve("docker-compose.yml"), "services: {}\n");
        assertThat(KitEnv.loadKitFolder(folder)).containsEntry("KIT_TEST_ONLY_VALUE", "from the kit folder");
    }

    @Test
    void pages_carry_the_theme_css_variables_for_light_and_dark() {
        Theme.Tokens tokens = Theme.tokens(kit.theme());
        assertThat(page("/").text())
                .contains(":root{--primary:" + tokens.light().get("--primary"))
                .contains(":root[data-scheme=\"dark\"]{--primary:")
                .contains("--bg:" + tokens.dark().get("--bg"))
                .contains("prefers-color-scheme: dark");
    }
}
