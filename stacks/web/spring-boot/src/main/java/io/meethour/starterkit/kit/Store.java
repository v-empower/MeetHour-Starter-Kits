package io.meethour.starterkit.kit;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Consumer;
import java.util.function.Function;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.SerializationFeature;

import org.springframework.stereotype.Component;

/**
 * A small JSON file store (data/kit-store.json, or KIT_STORE_PATH) so the kit runs with no database. Swap it for your
 * own database: every read and write goes through load() / update() here. One lock keeps concurrent requests from
 * overwriting each other's changes.
 */
@Component
public class Store {

    private static final SecureRandom RANDOM = new SecureRandom();

    private final KitEnv env;
    private final ReentrantLock lock = new ReentrantLock();

    public Store(KitEnv env) {
        this.env = env;
    }

    /** One meeting: a booked slot, a class, a webinar or a queue call. */
    public static class Session {
        public String id;
        public String title;
        public String kind; // slot | group | webinar | queue
        public String startsAt;
        public int durationMin;
        public int capacity;
        public String status; // scheduled | live | ended
        public String createdAt;
        // Not sent to browsers:
        @JsonInclude(JsonInclude.Include.NON_NULL) public String meetingId;
        @JsonInclude(JsonInclude.Include.NON_NULL) public String passcode;
        @JsonInclude(JsonInclude.Include.NON_NULL) public String demoExpiresAt;
    }

    /** One guest's place in a session. Only the hash of the guest's private link token is kept. */
    public static class Booking {
        public String id;
        public String sessionId;
        public String name;
        public String email;
        public String notes;
        public String status; // booked | waiting | admitted | joined | left | cancelled
        public String paymentStatus = "none"; // none | unpaid | paid
        @JsonInclude(JsonInclude.Include.NON_NULL) public Long amount;
        @JsonInclude(JsonInclude.Include.NON_NULL) public String currency;
        @JsonInclude(JsonInclude.Include.NON_NULL) public String paidAt;
        public String createdAt;
        public String updatedAt;
        public String tokenHash;
        @JsonInclude(JsonInclude.Include.NON_NULL) public String checkoutSessionId;
    }

    /** One purchase of a product (live shopping, fundraising). */
    public static class Order {
        public String id;
        public String productId;
        public String productName;
        public int quantity;
        public long amount;
        public String currency;
        public String buyerName;
        public String buyerEmail;
        public String status; // unpaid | paid
        public String createdAt;
        public String paidAt;
        public String tokenHash;
        @JsonInclude(JsonInclude.Include.NON_NULL) public String checkoutSessionId;
    }

    /** A webhook received from Meet Hour, stored after its signature was checked. */
    public static class WebhookEvent {
        public String id;
        public String type;
        public String meetingId;
        public String receivedAt;
        public boolean verified;
        public JsonNode data;
    }

    public static class Db {
        public List<Session> sessions = new ArrayList<>();
        public List<Booking> bookings = new ArrayList<>();
        public List<Order> orders = new ArrayList<>();
        public List<WebhookEvent> events = new ArrayList<>();
        public String seeded;
        public Map<String, Object> settings = new LinkedHashMap<>();
    }

    public Path path() {
        String configured = env.get("KIT_STORE_PATH");
        return configured.isEmpty() ? Path.of("data", "kit-store.json").toAbsolutePath() : Path.of(configured);
    }

    public Db load() {
        lock.lock();
        try {
            Path path = path();
            if (!Files.exists(path)) {
                return new Db();
            }
            Db db = Json.MAPPER.readValue(path.toFile(), Db.class);
            if (db.settings == null) {
                db.settings = new LinkedHashMap<>();
            }
            return db;
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        } finally {
            lock.unlock();
        }
    }

    public void save(Db db) {
        lock.lock();
        try {
            Path path = path();
            Path dir = path.toAbsolutePath().getParent();
            if (dir != null) {
                Files.createDirectories(dir);
            }
            Path tmp = path.resolveSibling(path.getFileName() + "." + ProcessHandle.current().pid() + ".tmp");
            Json.MAPPER.writer(SerializationFeature.INDENT_OUTPUT).writeValue(tmp.toFile(), db);
            Files.move(tmp, path, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        } finally {
            lock.unlock();
        }
    }

    /** Run a change against the store and save it (nothing is saved when the change throws). */
    public <T> T update(Function<Db, T> fn) {
        lock.lock();
        try {
            Db db = load();
            T out = fn.apply(db);
            save(db);
            return out;
        } finally {
            lock.unlock();
        }
    }

    public void change(Consumer<Db> fn) {
        update(db -> {
            fn.accept(db);
            return null;
        });
    }

    public static String id(String prefix) {
        byte[] bytes = new byte[6];
        RANDOM.nextBytes(bytes);
        return prefix + "_" + base64url(bytes);
    }

    public static String randomToken(int bytes) {
        byte[] b = new byte[bytes];
        RANDOM.nextBytes(b);
        return base64url(b);
    }

    public static String base64url(byte[] bytes) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }
}
