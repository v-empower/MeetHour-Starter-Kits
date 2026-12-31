package io.meethour.starterkit.web;

import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

import jakarta.servlet.http.HttpServletRequest;

import io.meethour.starterkit.kit.Json;
import io.meethour.starterkit.kit.Kit;
import io.meethour.starterkit.kit.KitError;
import io.meethour.starterkit.kit.KitService;
import io.meethour.starterkit.kit.MeetHourError;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.ui.ExtendedModelMap;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.annotation.ControllerAdvice;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.servlet.ModelAndView;
import org.springframework.web.servlet.resource.NoResourceFoundException;

/**
 * Errors: under /api the kit API's { error, message } shape (KitError as it is; MeetHourError → 503 demo_unavailable in
 * demo mode, 502 meethour in live mode, 402 plan_required for a missing plan feature), elsewhere the themed pages.
 */
@ControllerAdvice
public class Errors {

    private static final Logger log = LoggerFactory.getLogger(Errors.class);

    private final Kit kit;
    private final KitService service;
    private final Layout layout;

    public Errors(Kit kit, KitService service, Layout layout) {
        this.kit = kit;
        this.service = service;
        this.layout = layout;
    }

    private static boolean api(HttpServletRequest request) {
        return request.getRequestURI().startsWith("/api/");
    }

    private static ResponseEntity<Object> json(int status, Map<String, Object> body) {
        return ResponseEntity.status(status).header("Cache-Control", "no-store").body(body);
    }

    @ExceptionHandler(KitError.class)
    public ResponseEntity<Object> kitError(KitError e) {
        Map<String, Object> body = Json.of("error", e.code(), "message", e.getMessage());
        body.putAll(e.extra());
        return json(e.status(), body);
    }

    @ExceptionHandler(MeetHourError.class)
    public ResponseEntity<Object> meetHourError(MeetHourError e) {
        // One log line instead of a stack trace: these are answers from Meet Hour, not bugs in the kit.
        log.warn("Meet Hour: {} (status {}, code {})", e.getMessage(), e.status(), e.code());
        if (e.planMissing() && !kit.demo()) {
            String plan = service.plan();
            String name = plan.isEmpty() ? plan : plan.substring(0, 1).toUpperCase(Locale.ROOT) + plan.substring(1);
            return json(402, Json.of("error", "plan_required", "plan", plan, "message", "This needs the Meet Hour " + name + " plan."));
        }
        if (kit.demo()) {
            return json(503, Json.of("error", "demo_unavailable", "message", e.getMessage(), "code", e.code()));
        }
        return json(502, Json.of("error", "meethour", "message", e.getMessage(), "code", e.code()));
    }

    @ExceptionHandler({NoResourceFoundException.class, HttpRequestMethodNotSupportedException.class})
    public Object notFound(HttpServletRequest request) {
        if (api(request)) {
            return json(404, Json.of("error", "not_found", "message", "No such kit API route."));
        }
        return page(404, "Not found", "This page could not be found", "The link may be old or mistyped.");
    }

    @ExceptionHandler(Exception.class)
    public Object other(Exception e, HttpServletRequest request) {
        log.error("Request failed: {} {}", request.getMethod(), request.getRequestURI(), e);
        if (api(request)) {
            return json(500, Json.of("error", "server", "message", "Something went wrong. Please try again."));
        }
        return page(500, "Error", "Something went wrong", "Please try again in a moment.");
    }

    private ModelAndView page(int status, String title, String heading, String text) {
        ExtendedModelMap model = new ExtendedModelMap();
        layout.apply(model, title, null);
        model.addAttribute("heading", heading);
        model.addAttribute("text", text);
        ModelAndView view = new ModelAndView("message", new LinkedHashMap<>(model));
        view.setStatus(org.springframework.http.HttpStatusCode.valueOf(status));
        return view;
    }
}
