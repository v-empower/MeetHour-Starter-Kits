package io.meethour.starterkit;

import java.io.IOException;
import java.net.URISyntaxException;
import java.net.URL;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Comparator;
import java.util.logging.Level;
import java.util.logging.Logger;

import org.apache.catalina.Context;
import org.apache.catalina.LifecycleException;
import org.apache.catalina.WebResourceRoot;
import org.apache.catalina.connector.Connector;
import org.apache.catalina.startup.Tomcat;
import org.apache.catalina.valves.ErrorReportValve;
import org.apache.catalina.webresources.StandardRoot;
import org.apache.jasper.servlet.JasperInitializer;
import org.apache.tomcat.util.descriptor.web.ErrorPage;

import io.meethour.starterkit.web.ApiServlet;
import io.meethour.starterkit.web.PageServlet;

/**
 * Embedded Tomcat with the kit's servlets:
 *  - /api/*  ApiServlet: the kit API (contract/kit-api.md) and the Meet Hour and Stripe webhook receivers;
 *  - /       PageServlet: the pages (JSP views in src/main/webapp/WEB-INF/jsp), and everything else from the web
 *            root (css, js, theme photos) through Tomcat's default servlet; unknown paths get the themed 404 page.
 * The web root is src/main/webapp, packed into the jar as META-INF/resources (target/classes while developing).
 */
public final class KitServer {

    // Kept here so the levels stay set (java.util.logging holds loggers weakly).
    private static final Logger TOMCAT_LOG = Logger.getLogger("org.apache");

    private final Tomcat tomcat = new Tomcat();
    private final Connector connector;
    private final Path baseDir;

    public KitServer(App app, String address, int port) throws IOException {
        TOMCAT_LOG.setLevel(Level.WARNING);
        // Tomcat's working folder (compiled JSPs): a temporary folder, removed on stop.
        baseDir = Files.createTempDirectory("kit-tomcat-");
        tomcat.setBaseDir(baseDir.toString());

        connector = new Connector();
        connector.setPort(port);
        connector.setProperty("address", address);
        tomcat.setConnector(connector);
        tomcat.getHost().setAutoDeploy(false);
        // Plain error pages (no Tomcat version) for the few errors that do not reach a servlet.
        ErrorReportValve errors = new ErrorReportValve();
        errors.setShowReport(false);
        errors.setShowServerInfo(false);
        tomcat.getHost().getPipeline().addValve(errors);

        Path docBase = Files.createDirectories(baseDir.resolve("webroot"));
        Context ctx = tomcat.addContext("", docBase.toString());
        WebResourceRoot resources = new StandardRoot(ctx);
        resources.createWebResourceSet(WebResourceRoot.ResourceSetType.RESOURCE_JAR, "/", codeSource(), "/META-INF/resources");
        ctx.setResources(resources);
        ctx.setRequestCharacterEncoding("UTF-8");
        ctx.setResponseCharacterEncoding("UTF-8");
        ctx.addServletContainerInitializer(new JasperInitializer(), null); // JSP support
        Tomcat.initWebappDefaults(ctx); // the default (static files) and JSP servlets, MIME types

        Tomcat.addServlet(ctx, "api", new ApiServlet(app));
        ctx.addServletMappingDecoded("/api/*", "api");
        Tomcat.addServlet(ctx, "pages", new PageServlet(app));
        ctx.addServletMappingDecoded("/", "pages");
        ErrorPage notFound = new ErrorPage();
        notFound.setErrorCode(404);
        notFound.setLocation("/404");
        ctx.addErrorPage(notFound);
    }

    /** The jar (or target/classes) this class was loaded from: the web root is in it, under META-INF/resources. */
    private static URL codeSource() {
        try {
            return KitServer.class.getProtectionDomain().getCodeSource().getLocation().toURI().toURL();
        } catch (URISyntaxException | IOException e) {
            throw new IllegalStateException("Cannot find the app's own jar", e);
        }
    }

    public KitServer start() throws LifecycleException {
        tomcat.start();
        return this;
    }

    /** The port it listens on (the real one when started with port 0). */
    public int port() {
        return connector.getLocalPort();
    }

    public void await() {
        tomcat.getServer().await();
    }

    public void stop() throws LifecycleException {
        tomcat.stop();
        tomcat.destroy();
        try (var files = Files.walk(baseDir)) {
            files.sorted(Comparator.reverseOrder()).forEach(p -> p.toFile().delete());
        } catch (IOException e) {
            // A temporary folder: the system cleans it up.
        }
    }
}
