package io.meethour.starterkit;

import io.meethour.starterkit.kit.KitEnv;

/**
 * Meet Hour starter kit: the web pages (home, booking, waiting room, the embedded meeting, host dashboard) and the kit
 * API (contract/kit-api.md) on plain Jakarta Servlets and JSP, in one runnable jar: java -jar target/kit.jar.
 * Settings come from the environment or the kit folder's .env (KitEnv); kit.config.json and kit/catalog.json are read
 * from the working directory. PORT (default 8080) is the port it listens on, on every address (0.0.0.0).
 */
public final class Main {

    private Main() {}

    public static void main(String[] args) throws Exception {
        KitEnv env = new KitEnv();
        int port = env.get("PORT").matches("\\d{1,5}") ? Integer.parseInt(env.get("PORT")) : 8080;
        App app = new App(env);
        KitServer server = new KitServer(app, "0.0.0.0", port).start();
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            try {
                server.stop();
            } catch (Exception e) {
                // Stopping anyway.
            }
            app.store.close();
        }));
        System.out.printf("Meet Hour starter kit on http://localhost:%d (%s mode, %s × %s)%n", server.port(), app.kit.mode(),
                app.kit.theme().get("key"), app.kit.useCase().get("key"));
        server.await();
    }
}
