package io.meethour.starterkit.web;

import java.util.Map;

import io.meethour.starterkit.kit.KitService;

import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

/**
 * Webhook receivers. Meet Hour (Developers › Webhooks: join_meeting, exit_meeting, save_meeting_recording) signs with
 * X-Signature, Stripe (checkout.session.completed) with Stripe-Signature; both are checked over the raw body before
 * anything is stored.
 */
@RestController
public class WebhookController {

    private final KitService service;

    public WebhookController(KitService service) {
        this.service = service;
    }

    @PostMapping("/api/webhooks/meethour")
    public Map<String, Object> meethour(@RequestBody(required = false) byte[] raw, @RequestHeader(value = "X-Signature", required = false) String signature) {
        return service.receiveWebhook(raw == null ? new byte[0] : raw, signature);
    }

    @PostMapping("/api/webhooks/stripe")
    public Map<String, Object> stripe(@RequestBody(required = false) byte[] raw, @RequestHeader(value = "Stripe-Signature", required = false) String signature) {
        return service.receiveStripeWebhook(raw == null ? new byte[0] : raw, signature);
    }
}
