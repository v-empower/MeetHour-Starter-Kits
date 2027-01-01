package io.meethour.starterkit;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/**
 * Meet Hour starter kit: the web pages (home, booking, waiting room, the embedded meeting, host dashboard) and the kit
 * API (contract/kit-api.md) in one Spring Boot app. Settings come from the environment or the kit folder's .env
 * (io.meethour.starterkit.kit.KitEnv); kit.config.json, kit/catalog.json and public/themes are read from the
 * working directory.
 */
@SpringBootApplication
public class KitApplication {

    public static void main(String[] args) {
        SpringApplication.run(KitApplication.class, args);
    }
}
