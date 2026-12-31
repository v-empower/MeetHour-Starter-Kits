package io.meethour.starterkit.kit;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.SecureRandom;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Supplier;

/**
 * The kit's data in SQLite (data/kit.sqlite, or KIT_DB_PATH) through plain JDBC, so the kit runs with no database
 * server. The tables are created at the first use. Swap it for your own database: every read and write goes through
 * this class. One connection and one lock: SQLite writes one at a time anyway, and {@link #inTransaction} keeps a check
 * and its write together (two guests booking the same slot at once).
 */
public class Store implements AutoCloseable {

    private static final SecureRandom RANDOM = new SecureRandom();

    private static final List<String> SCHEMA = List.of(
            """
            CREATE TABLE IF NOT EXISTS sessions (
              id TEXT PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL, starts_at TEXT NOT NULL, duration_min INTEGER NOT NULL,
              capacity INTEGER NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL,
              meeting_id TEXT, passcode TEXT, demo_expires_at TEXT)""",
            """
            CREATE TABLE IF NOT EXISTS bookings (
              id TEXT PRIMARY KEY, session_id TEXT NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL, notes TEXT NOT NULL,
              status TEXT NOT NULL, payment_status TEXT NOT NULL, amount INTEGER, currency TEXT, paid_at TEXT,
              created_at TEXT NOT NULL, updated_at TEXT NOT NULL, token_hash TEXT NOT NULL, checkout_session_id TEXT)""",
            "CREATE INDEX IF NOT EXISTS bookings_session ON bookings (session_id)",
            """
            CREATE TABLE IF NOT EXISTS orders (
              id TEXT PRIMARY KEY, product_id TEXT NOT NULL, product_name TEXT NOT NULL, quantity INTEGER NOT NULL,
              amount INTEGER NOT NULL, currency TEXT NOT NULL, buyer_name TEXT NOT NULL, buyer_email TEXT NOT NULL,
              status TEXT NOT NULL, created_at TEXT NOT NULL, paid_at TEXT, token_hash TEXT NOT NULL, checkout_session_id TEXT)""",
            """
            CREATE TABLE IF NOT EXISTS webhook_events (
              seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL, type TEXT NOT NULL, meeting_id TEXT NOT NULL,
              received_at TEXT NOT NULL, verified INTEGER NOT NULL, data TEXT)""",
            "CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)");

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
        // Never sent to browsers:
        public String meetingId;
        public String passcode;
        public String demoExpiresAt;
    }

    /** One guest's place in a session. Only the hash of the guest's private link token is kept. */
    public static class Booking {
        public String id;
        public String sessionId;
        public String name;
        public String email;
        public String notes = "";
        public String status; // booked | waiting | admitted | joined | left | cancelled
        public String paymentStatus = "none"; // none | unpaid | paid
        public Long amount;
        public String currency;
        public String paidAt;
        public String createdAt;
        public String updatedAt;
        public String tokenHash;
        public String checkoutSessionId;
    }

    /** One purchase of a product (live shopping) or a gift (fundraising). Only the hash of the order token is kept. */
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
        public String checkoutSessionId;
    }

    /** A webhook received from Meet Hour, stored after its signature was checked. data: the event's data as JSON text. */
    public static class WebhookEvent {
        public String id;
        public String type;
        public String meetingId;
        public String receivedAt;
        public boolean verified;
        public String data;
    }

    private final KitEnv env;
    private final ReentrantLock lock = new ReentrantLock();
    private Connection connection;
    private Path openPath;

    public Store(KitEnv env) {
        this.env = env;
    }

    public Path path() {
        String configured = env.get("KIT_DB_PATH");
        return (configured.isEmpty() ? Path.of("data", "kit.sqlite") : Path.of(configured)).toAbsolutePath();
    }

    /** The open connection; opened (and the tables made) at the first use, again when KIT_DB_PATH changes (tests). */
    private Connection db() throws SQLException {
        Path path = path();
        if (connection == null || !path.equals(openPath)) {
            close();
            try {
                Files.createDirectories(path.getParent());
            } catch (IOException e) {
                throw new UncheckedIOException(e);
            }
            connection = DriverManager.getConnection("jdbc:sqlite:" + path);
            try (Statement st = connection.createStatement()) {
                st.execute("PRAGMA busy_timeout = 5000");
                for (String ddl : SCHEMA) {
                    st.execute(ddl);
                }
            }
            openPath = path;
        }
        return connection;
    }

    @Override
    public void close() {
        lock.lock();
        try {
            if (connection != null) {
                connection.close();
            }
        } catch (SQLException e) {
            // Closing anyway.
        } finally {
            connection = null;
            openPath = null;
            lock.unlock();
        }
    }

    @FunctionalInterface
    private interface Work<T> {
        T run(Connection c) throws SQLException;
    }

    private <T> T with(Work<T> work) {
        lock.lock();
        try {
            return work.run(db());
        } catch (SQLException e) {
            throw new IllegalStateException("SQLite: " + e.getMessage(), e);
        } finally {
            lock.unlock();
        }
    }

    /** Run reads and writes as one transaction: all of them or (when fn throws) none. */
    public <T> T inTransaction(Supplier<T> fn) {
        lock.lock();
        try {
            Connection c = db();
            if (!c.getAutoCommit()) {
                return fn.get(); // already inside one
            }
            c.setAutoCommit(false);
            try {
                T out = fn.get();
                c.commit();
                return out;
            } catch (RuntimeException e) {
                c.rollback();
                throw e;
            } finally {
                c.setAutoCommit(true);
            }
        } catch (SQLException e) {
            throw new IllegalStateException("SQLite: " + e.getMessage(), e);
        } finally {
            lock.unlock();
        }
    }

    private static PreparedStatement prepare(Connection c, String sql, Object... args) throws SQLException {
        PreparedStatement ps = c.prepareStatement(sql);
        for (int i = 0; i < args.length; i++) {
            ps.setObject(i + 1, args[i] instanceof Boolean b ? (b ? 1 : 0) : args[i]);
        }
        return ps;
    }

    @FunctionalInterface
    private interface Row<T> {
        T map(ResultSet rs) throws SQLException;
    }

    private <T> List<T> query(Row<T> row, String sql, Object... args) {
        return with(c -> {
            try (PreparedStatement ps = prepare(c, sql, args); ResultSet rs = ps.executeQuery()) {
                List<T> out = new ArrayList<>();
                while (rs.next()) {
                    out.add(row.map(rs));
                }
                return out;
            }
        });
    }

    private <T> T one(Row<T> row, String sql, Object... args) {
        List<T> list = query(row, sql, args);
        return list.isEmpty() ? null : list.get(0);
    }

    private int update(String sql, Object... args) {
        return with(c -> {
            try (PreparedStatement ps = prepare(c, sql, args)) {
                return ps.executeUpdate();
            }
        });
    }

    private static Long longOrNull(ResultSet rs, String column) throws SQLException {
        long v = rs.getLong(column);
        return rs.wasNull() ? null : v;
    }

    // ---- Sessions --------------------------------------------------------------------------------------------------

    private static Session session(ResultSet rs) throws SQLException {
        Session s = new Session();
        s.id = rs.getString("id");
        s.title = rs.getString("title");
        s.kind = rs.getString("kind");
        s.startsAt = rs.getString("starts_at");
        s.durationMin = rs.getInt("duration_min");
        s.capacity = rs.getInt("capacity");
        s.status = rs.getString("status");
        s.createdAt = rs.getString("created_at");
        s.meetingId = rs.getString("meeting_id");
        s.passcode = rs.getString("passcode");
        s.demoExpiresAt = rs.getString("demo_expires_at");
        return s;
    }

    public Session session(String id) {
        return one(Store::session, "SELECT * FROM sessions WHERE id = ?", id);
    }

    /** Every session, soonest first. */
    public List<Session> sessions() {
        return query(Store::session, "SELECT * FROM sessions ORDER BY starts_at, rowid");
    }

    public void save(Session s) {
        update("""
                INSERT INTO sessions (id, title, kind, starts_at, duration_min, capacity, status, created_at, meeting_id, passcode, demo_expires_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (id) DO UPDATE SET title = excluded.title, kind = excluded.kind, starts_at = excluded.starts_at,
                  duration_min = excluded.duration_min, capacity = excluded.capacity, status = excluded.status,
                  meeting_id = excluded.meeting_id, passcode = excluded.passcode, demo_expires_at = excluded.demo_expires_at""",
                s.id, s.title, s.kind, s.startsAt, s.durationMin, s.capacity, s.status, s.createdAt, s.meetingId, s.passcode, s.demoExpiresAt);
    }

    /** Start times of booked one-to-one slots (a slot with an active booking). */
    public Set<String> takenSlots() {
        return new LinkedHashSet<>(query(rs -> rs.getString(1), """
                SELECT DISTINCT s.starts_at FROM sessions s JOIN bookings b ON b.session_id = s.id
                WHERE s.kind = 'slot' AND b.status <> 'cancelled'"""));
    }

    /** Bookings of a session that are not cancelled. */
    public int activeBookings(String sessionId) {
        Integer n = one(rs -> rs.getInt(1), "SELECT COUNT(*) FROM bookings WHERE session_id = ? AND status <> 'cancelled'", sessionId);
        return n == null ? 0 : n;
    }

    /** join_meeting webhook: the sessions of that Meet Hour meeting are live. */
    public void markLive(String meetingId) {
        update("UPDATE sessions SET status = 'live' WHERE meeting_id = ?", meetingId);
    }

    // ---- Bookings --------------------------------------------------------------------------------------------------

    private static Booking booking(ResultSet rs) throws SQLException {
        Booking b = new Booking();
        b.id = rs.getString("id");
        b.sessionId = rs.getString("session_id");
        b.name = rs.getString("name");
        b.email = rs.getString("email");
        b.notes = rs.getString("notes");
        b.status = rs.getString("status");
        b.paymentStatus = rs.getString("payment_status");
        b.amount = longOrNull(rs, "amount");
        b.currency = rs.getString("currency");
        b.paidAt = rs.getString("paid_at");
        b.createdAt = rs.getString("created_at");
        b.updatedAt = rs.getString("updated_at");
        b.tokenHash = rs.getString("token_hash");
        b.checkoutSessionId = rs.getString("checkout_session_id");
        return b;
    }

    public Booking booking(String id) {
        return one(Store::booking, "SELECT * FROM bookings WHERE id = ?", id);
    }

    /** The bookings of a session that are not cancelled, oldest first. */
    public List<Booking> bookingsOf(String sessionId) {
        return query(Store::booking, "SELECT * FROM bookings WHERE session_id = ? AND status <> 'cancelled' ORDER BY created_at, rowid", sessionId);
    }

    /** Guests in the waiting room, oldest first. */
    public List<Booking> waiting() {
        return query(Store::booking, "SELECT * FROM bookings WHERE status = 'waiting' ORDER BY created_at, rowid");
    }

    public void save(Booking b) {
        update("""
                INSERT INTO bookings (id, session_id, name, email, notes, status, payment_status, amount, currency, paid_at, created_at, updated_at,
                  token_hash, checkout_session_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (id) DO UPDATE SET name = excluded.name, email = excluded.email, notes = excluded.notes, status = excluded.status,
                  payment_status = excluded.payment_status, amount = excluded.amount, currency = excluded.currency, paid_at = excluded.paid_at,
                  updated_at = excluded.updated_at, checkout_session_id = excluded.checkout_session_id""",
                b.id, b.sessionId, b.name, b.email, b.notes == null ? "" : b.notes, b.status, b.paymentStatus == null ? "none" : b.paymentStatus,
                b.amount, b.currency, b.paidAt, b.createdAt, b.updatedAt, b.tokenHash, b.checkoutSessionId);
    }

    // ---- Orders ----------------------------------------------------------------------------------------------------

    private static Order order(ResultSet rs) throws SQLException {
        Order o = new Order();
        o.id = rs.getString("id");
        o.productId = rs.getString("product_id");
        o.productName = rs.getString("product_name");
        o.quantity = rs.getInt("quantity");
        o.amount = rs.getLong("amount");
        o.currency = rs.getString("currency");
        o.buyerName = rs.getString("buyer_name");
        o.buyerEmail = rs.getString("buyer_email");
        o.status = rs.getString("status");
        o.createdAt = rs.getString("created_at");
        o.paidAt = rs.getString("paid_at");
        o.tokenHash = rs.getString("token_hash");
        o.checkoutSessionId = rs.getString("checkout_session_id");
        return o;
    }

    public Order order(String id) {
        return one(Store::order, "SELECT * FROM orders WHERE id = ?", id);
    }

    /** The latest orders, newest first. */
    public List<Order> latestOrders(int limit) {
        return query(Store::order, "SELECT * FROM orders ORDER BY rowid DESC LIMIT ?", limit);
    }

    public void save(Order o) {
        update("""
                INSERT INTO orders (id, product_id, product_name, quantity, amount, currency, buyer_name, buyer_email, status, created_at, paid_at,
                  token_hash, checkout_session_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (id) DO UPDATE SET status = excluded.status, paid_at = excluded.paid_at, checkout_session_id = excluded.checkout_session_id""",
                o.id, o.productId, o.productName, o.quantity, o.amount, o.currency, o.buyerName, o.buyerEmail, o.status, o.createdAt, o.paidAt,
                o.tokenHash, o.checkoutSessionId);
        update("DELETE FROM orders WHERE rowid NOT IN (SELECT rowid FROM orders ORDER BY rowid DESC LIMIT 500)");
    }

    // ---- Webhook events --------------------------------------------------------------------------------------------

    private static WebhookEvent event(ResultSet rs) throws SQLException {
        WebhookEvent e = new WebhookEvent();
        e.id = rs.getString("id");
        e.type = rs.getString("type");
        e.meetingId = rs.getString("meeting_id");
        e.receivedAt = rs.getString("received_at");
        e.verified = rs.getInt("verified") != 0;
        e.data = rs.getString("data");
        return e;
    }

    /** Keep a verified event (the latest 200 are kept). */
    public void add(WebhookEvent e) {
        update("INSERT INTO webhook_events (id, type, meeting_id, received_at, verified, data) VALUES (?, ?, ?, ?, ?, ?)",
                e.id, e.type, e.meetingId, e.receivedAt, e.verified, e.data);
        update("DELETE FROM webhook_events WHERE seq NOT IN (SELECT seq FROM webhook_events ORDER BY seq DESC LIMIT 200)");
    }

    /** The latest events, newest first. */
    public List<WebhookEvent> latestEvents(int limit) {
        return query(Store::event, "SELECT * FROM webhook_events ORDER BY seq DESC LIMIT ?", limit);
    }

    // ---- Settings (the host's Meeting settings, the sample data marker) -------------------------------------------

    public String setting(String key) {
        return one(rs -> rs.getString(1), "SELECT value FROM settings WHERE key = ?", key);
    }

    public void setting(String key, String value) {
        if (value == null) {
            update("DELETE FROM settings WHERE key = ?", key);
        } else {
            update("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", key, value);
        }
    }

    // ---- Ids and secrets -------------------------------------------------------------------------------------------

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
