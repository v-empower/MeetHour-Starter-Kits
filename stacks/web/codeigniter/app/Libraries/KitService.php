<?php

declare(strict_types=1);

namespace App\Libraries;

use App\Exceptions\KitError;
use App\Exceptions\MeetHourError;
use App\Libraries\Http\HttpClient;
use App\Libraries\Http\HttpUnreachable;
use App\Models\KitStore;

/**
 * The kit API's logic (contract/kit-api.md): slots, sessions, bookings, waiting room, joining, payments (paid
 * bookings, products and orders), the silent observer, host dashboard, webhooks. The controllers
 * (app/Controllers/KitApi.php, Webhooks.php) call these methods; nothing here knows about HTTP requests. Rows come
 * from the store (app/Models/KitStore.php) as arrays with the column names; the *Out() methods turn them into the
 * contract's JSON objects.
 */
final class KitService
{
    public const SAMPLE_NAMES = ['Jordan Reyes', 'Priya Nair', 'Sam Okafor', 'Lena Fischer', 'Mateo García', 'Aiko Tanaka'];

    private const EMAIL = '/^[^\s@]+@[^\s@]+\.[^\s@]+$/u';

    public function __construct(private readonly MeetHour $meethour, private readonly Stripe $stripe, private readonly HttpClient $http) {}

    // ---- Helpers ---------------------------------------------------------------------------------------------------

    public static function id(string $prefix): string
    {
        return $prefix . '_' . self::base64url(random_bytes(6));
    }

    public static function base64url(string $bytes): string
    {
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
    }

    public static function hash(string $value): string
    {
        return hash('sha256', $value);
    }

    private static function str(mixed $v): string
    {
        return is_scalar($v) ? (string) $v : '';
    }

    private static function num(mixed $v): float
    {
        return is_numeric($v) ? (float) $v : 0.0;
    }

    private function session(string $id): ?array
    {
        return KitStore::one('SELECT * FROM sessions WHERE id = ?', [$id]);
    }

    private function booking(string $id): ?array
    {
        return KitStore::one('SELECT * FROM bookings WHERE id = ?', [$id]);
    }

    private static function startsMs(array $s): int
    {
        return Clock::ms($s['starts_at']);
    }

    private static function endsMs(array $s): int
    {
        return self::startsMs($s) + (int) $s['duration_min'] * 60_000;
    }

    private static function activeBookings(string $sessionId): int
    {
        return (int) KitStore::value("SELECT COUNT(*) FROM bookings WHERE session_id = ? AND status != 'cancelled'", [$sessionId]);
    }

    // ---- What browsers and the mobile app see ----------------------------------------------------------------------

    public static function sessionOut(array $s): array
    {
        $status = $s['status'] === 'scheduled' && self::endsMs($s) < Clock::nowMs() ? 'ended' : $s['status'];

        return [
            'id' => $s['id'],
            'title' => $s['title'],
            'kind' => $s['kind'],
            'startsAt' => $s['starts_at'],
            'durationMin' => (int) $s['duration_min'],
            'capacity' => (int) $s['capacity'],
            'seatsLeft' => max(0, (int) $s['capacity'] - self::activeBookings($s['id'])),
            'status' => $status,
            'hasMeeting' => (bool) $s['meeting_id'],
        ];
    }

    public static function bookingOut(array $b): array
    {
        $payment = $b['payment_status'] ?: 'none';

        return [
            'id' => $b['id'],
            'sessionId' => $b['session_id'],
            'name' => $b['name'],
            'email' => $b['email'],
            'notes' => (string) $b['notes'],
            'status' => $b['status'],
            'paymentStatus' => $payment,
            'amount' => $payment !== 'none' ? (int) $b['amount'] : null,
            'currency' => $payment !== 'none' ? $b['currency'] : null,
            'createdAt' => $b['created_at'],
            'updatedAt' => $b['updated_at'],
        ];
    }

    public static function orderOut(array $o): array
    {
        return [
            'id' => $o['id'],
            'productId' => $o['product_id'],
            'productName' => $o['product_name'],
            'quantity' => (int) $o['quantity'],
            'amount' => (int) $o['amount'],
            'currency' => $o['currency'],
            'buyerName' => $o['buyer_name'],
            'buyerEmail' => $o['buyer_email'],
            'status' => $o['status'],
            'createdAt' => $o['created_at'],
            'paidAt' => $o['paid_at'],
        ];
    }

    public static function eventOut(array $e): array
    {
        return [
            'id' => $e['event_id'],
            'type' => $e['type'],
            'meetingId' => $e['meeting_id'],
            'receivedAt' => $e['received_at'],
            'verified' => (bool) $e['verified'],
            'data' => $e['data'] === null ? null : json_decode((string) $e['data']),
        ];
    }

    // ---- Sample data -----------------------------------------------------------------------------------------------

    /** Sample data for demo mode, relative to now, added once. */
    public function ensureSeeded(): void
    {
        if (KitStore::setting('seeded')) {
            return;
        }
        KitStore::transaction(function () {
            if (KitStore::setting('seeded')) {
                return;
            }
            $u = Kit::useCase();
            $t = Kit::theme();
            $kind = Kit::sessionKind();
            $now = Clock::nowMs();
            $mk = function (string $title, int $minutes) use ($u, $kind, $now): array {
                $row = ['id' => self::id('s'), 'title' => $title, 'kind' => $kind, 'starts_at' => Clock::iso((int) ceil(($now + $minutes * 60_000) / 300_000) * 300_000),
                    'duration_min' => $u['session']['durationMin'], 'capacity' => $u['session']['capacity'], 'status' => 'scheduled', 'created_at' => Clock::iso($now)];
                KitStore::insert('sessions', $row);

                return $row;
            };
            // Sample bookings of paid use cases are paid already.
            $payment = Kit::paidBookings() ? Kit::payment() : null;
            $book = fn (array $s, string $name, string $status) => KitStore::insert('bookings', [
                'id' => self::id('b'), 'session_id' => $s['id'], 'name' => $name, 'email' => mb_strtolower(explode(' ', $name)[0]) . '@example.com', 'notes' => '',
                'status' => $status, 'created_at' => Clock::iso($now), 'updated_at' => Clock::iso($now), 'token_hash' => self::hash(self::base64url(random_bytes(24))),
                'payment_status' => $payment ? 'paid' : 'none', 'amount' => $payment['price'] ?? null, 'currency' => $payment['currency'] ?? null,
                'paid_at' => $payment ? Clock::iso($now) : null,
            ]);
            if (Kit::mode() === 'demo') {
                if ($kind === 'group' || $kind === 'webinar') {
                    $title = ($t['texts']['title'] ?? '') ?: $u['shortName'];
                    $sessions = [$mk($title, 5), $mk($title, 24 * 60), $mk($title, 3 * 24 * 60)];
                    foreach (array_slice(self::SAMPLE_NAMES, 0, 3) as $name) {
                        $book($sessions[0], $name, 'booked');
                    }
                } else {
                    $visit = $mk($u['shortName'], 0);
                    $later = $mk($u['shortName'], 26 * 60);
                    $book($visit, self::SAMPLE_NAMES[0], $u['admit'] ? 'waiting' : 'booked');
                    $book($later, self::SAMPLE_NAMES[1], 'booked');
                }
                // Two paid sample orders for the host's Orders tab (live shopping, fundraising).
                foreach (array_slice(Kit::products(), 0, 2) as $i => $product) {
                    $name = self::SAMPLE_NAMES[3 + $i];
                    $at = Clock::iso($now - (2 - $i) * 60_000);
                    KitStore::insert('orders', [
                        'id' => self::id('o'), 'product_id' => $product['id'], 'product_name' => $product['name'], 'quantity' => 1, 'amount' => $product['price'],
                        'currency' => $product['currency'], 'buyer_name' => $name, 'buyer_email' => mb_strtolower(explode(' ', $name)[0]) . '@example.com',
                        'status' => 'paid', 'created_at' => $at, 'paid_at' => $at, 'token_hash' => self::hash(self::base64url(random_bytes(24))),
                    ]);
                }
            }
            KitStore::putSetting('seeded', Clock::iso($now));
        });
    }

    // ---- Public endpoints ------------------------------------------------------------------------------------------

    /** Free times on a day: every durationMin from 09:00 to 17:00 in KIT_TIMEZONE, weekdays, future only. */
    public function slots(string $date): array
    {
        if (! preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $date, $m) || ! checkdate((int) $m[2], (int) $m[3], (int) $m[1])) {
            throw new KitError('invalid_date', 'Use a date like 2026-12-30.', 422);
        }
        $this->ensureSeeded();
        $u = Kit::useCase();
        $tz = Kit::timezone();
        $duration = max(5, (int) $u['session']['durationMin']);
        $weekday = Clock::local(Clock::zoned($date, 12, 0, $tz), $tz)->format('D');
        $taken = array_flip(array_column(KitStore::all(
            "SELECT DISTINCT s.starts_at FROM sessions s JOIN bookings b ON b.session_id = s.id WHERE s.kind = 'slot' AND b.status != 'cancelled'"
        ), 'starts_at'));
        $now = Clock::nowMs();
        $out = [];
        if (! in_array($weekday, ['Sat', 'Sun'], true)) {
            for ($minutes = 9 * 60; $minutes + $duration <= 17 * 60; $minutes += $duration) {
                $t = Clock::zoned($date, intdiv($minutes, 60), $minutes % 60, $tz);
                if ($t > $now) {
                    $out[] = ['startsAt' => Clock::iso($t), 'available' => ! isset($taken[Clock::iso($t)])];
                }
            }
        }

        return ['date' => $date, 'timezone' => $tz, 'slots' => $out];
    }

    /** Upcoming and live classes / webinars, soonest first. */
    public function sessions(): array
    {
        $this->ensureSeeded();
        $now = Clock::nowMs();
        $rows = KitStore::all("SELECT * FROM sessions WHERE kind IN ('group', 'webinar') AND status != 'ended' ORDER BY starts_at");

        return ['sessions' => array_values(array_map(self::sessionOut(...), array_filter($rows, fn ($s) => self::endsMs($s) > $now)))];
    }

    public function createBooking(array $input): array
    {
        $this->ensureSeeded();
        $u = Kit::useCase();
        $kind = Kit::sessionKind();
        $name = mb_substr(trim(self::str($input['name'] ?? '')), 0, 60);
        $email = mb_strtolower(trim(self::str($input['email'] ?? '')));
        if ($name === '') {
            throw new KitError('invalid', 'Please enter your name.', 422);
        }
        if (($kind !== 'queue' || $email !== '') && ! preg_match(self::EMAIL, $email)) {
            throw new KitError('invalid', 'Please enter a valid e-mail address.', 422);
        }
        $guestToken = self::base64url(random_bytes(32));
        // Paid use cases: the booking holds its place unpaid; joining needs it paid (contract › Payments).
        $payment = Kit::paidBookings() ? Kit::payment() : null;

        [$booking, $session] = KitStore::transaction(function () use ($input, $u, $kind, $name, $email, $guestToken, $payment) {
            $now = Clock::nowMs();
            $newSession = fn (string $startsAt) => ['id' => self::id('s'), 'title' => $u['shortName'], 'kind' => $kind, 'starts_at' => $startsAt,
                'duration_min' => $u['session']['durationMin'], 'capacity' => 1, 'status' => 'scheduled', 'created_at' => Clock::iso($now)];
            if ($kind === 'slot') {
                $ms = Clock::parse($input['startsAt'] ?? null);
                $startsAt = $ms === null ? '' : Clock::iso($ms);
                if ($startsAt === '' || $ms < $now || ! $this->slotOffered($startsAt)) {
                    throw new KitError('invalid_slot', 'Please pick one of the free times.', 422);
                }
                $clash = KitStore::value("SELECT 1 FROM sessions s JOIN bookings b ON b.session_id = s.id WHERE s.kind = 'slot' AND s.starts_at = ? AND b.status != 'cancelled' LIMIT 1", [$startsAt]);
                if ($clash) {
                    throw new KitError('taken', 'Someone just booked this time. Please pick another.', 409);
                }
                $session = $newSession($startsAt);
                KitStore::insert('sessions', $session);
            } elseif ($kind === 'queue') {
                $session = $newSession(Clock::iso($now));
                KitStore::insert('sessions', $session);
            } else {
                $session = KitStore::one('SELECT * FROM sessions WHERE id = ? AND kind = ?', [self::str($input['sessionId'] ?? ''), $kind]);
                if (! $session || self::endsMs($session) < $now) {
                    throw new KitError('not_found', 'This session is not available any more.', 404);
                }
                if (self::activeBookings($session['id']) >= (int) $session['capacity']) {
                    throw new KitError('full', $u['copy']['book']['full'] ?? 'This session is full.', 409);
                }
            }
            $booking = [
                'id' => self::id('b'), 'session_id' => $session['id'], 'name' => $name, 'email' => $email,
                'notes' => mb_substr(trim(self::str($input['notes'] ?? '')), 0, 500),
                'status' => $kind === 'queue' ? 'waiting' : 'booked', 'created_at' => Clock::iso($now), 'updated_at' => Clock::iso($now),
                'token_hash' => self::hash($guestToken),
                'payment_status' => $payment ? 'unpaid' : 'none', 'amount' => $payment['price'] ?? null, 'currency' => $payment['currency'] ?? null,
            ];
            KitStore::insert('bookings', $booking);

            return [$booking, $session];
        });

        // Live mode schedules the Meet Hour meeting at once (the host dashboard shows "Scheduled on Meet Hour").
        if (Kit::mode() === 'live') {
            if ($kind === 'webinar') {
                $this->ensureMeeting($session['id']);
                $meetingId = $this->session($session['id'])['meeting_id'] ?? null;
                if ($meetingId && $email !== '') {
                    try {
                        $this->meethour->addRegistrant($meetingId, $name, $email);
                    } catch (MeetHourError) {
                        // Registration on Meet Hour is a bonus (reminder e-mails); the kit's own booking stands.
                    }
                }
            } elseif ($kind === 'slot' || $kind === 'queue') {
                $this->ensureMeeting($session['id']);
            }
        }

        return ['booking' => self::bookingOut($booking), 'session' => self::sessionOut($this->session($session['id'])), 'guestToken' => $guestToken];
    }

    private function slotOffered(string $startsAt): bool
    {
        $local = Clock::local(Clock::ms($startsAt), Kit::timezone())->format('Y-m-d');
        foreach ($this->slots($local)['slots'] as $slot) {
            if ($slot['startsAt'] === $startsAt) {
                return true;
            }
        }

        return false;
    }

    private function guestBooking(string $bookingId, ?string $token): array
    {
        $b = $this->booking($bookingId);
        if (! $b || $token === null || $token === '' || ! hash_equals($b['token_hash'], self::hash($token))) {
            throw new KitError('not_found', 'This booking was not found.', 404);
        }

        return $b;
    }

    public function getBooking(string $bookingId, ?string $token): array
    {
        $b = $this->syncBookingPayment($this->guestBooking($bookingId, $token));

        return ['booking' => self::bookingOut($b), 'session' => self::sessionOut($this->session($b['session_id']))];
    }

    public function checkin(string $bookingId, ?string $token): array
    {
        $b = $this->guestBooking($bookingId, $token);
        if ($b['status'] === 'booked') {
            KitStore::update('bookings', $b['id'], ['status' => 'waiting', 'updated_at' => Clock::now()]);
            $b = $this->booking($b['id']);
        }

        return ['booking' => self::bookingOut($b)];
    }

    public function join(string $bookingId, ?string $token): array
    {
        $b = $this->guestBooking($bookingId, $token);
        $s = $this->session($b['session_id']);
        $u = Kit::useCase();
        $now = Clock::nowMs();
        if ($b['status'] === 'cancelled') {
            throw new KitError('cancelled', 'This booking was cancelled.', 409);
        }
        $b = $this->syncBookingPayment($b);
        if ($b['payment_status'] === 'unpaid') {
            throw new KitError('payment_required', $u['copy']['pay']['required'] ?? 'Please pay to join.', 402);
        }
        if ($u['admit'] && ! in_array($b['status'], ['admitted', 'joined'], true)) {
            throw new KitError('not_admitted', 'Please wait to be let in.', 409);
        }
        if (! $u['admit'] && Kit::mode() === 'live') {
            if ($now < self::startsMs($s) - Kit::joinEarlyMinutes() * 60_000) {
                throw new KitError('too_early', 'It is too early to join.', 409, ['startsAt' => $s['starts_at']]);
            }
            if ($now > self::endsMs($s)) {
                throw new KitError('ended', 'This session has ended.', 409);
            }
        }
        $join = $this->meetingJoin($s['id'], 'guest', $b['name'], $b['email'], 'guest-' . $b['id']);
        KitStore::update('bookings', $b['id'], ['status' => 'joined', 'updated_at' => Clock::now()]);

        return ['join' => $join];
    }

    /** Create the Meet Hour meeting for a session when it has none yet (live mode). */
    private function ensureMeeting(string $sessionId): void
    {
        $s = $this->session($sessionId);
        if ($s['meeting_id']) {
            return;
        }
        $passcode = substr((string) preg_replace('/[^A-Za-z0-9]/', 'x', self::base64url(random_bytes(6))), 0, 8);
        $created = $s['kind'] === 'webinar'
            ? $this->meethour->scheduleWebinar($s['title'], self::startsMs($s), (int) $s['duration_min'])
            : $this->meethour->scheduleMeeting($s['title'], self::startsMs($s), (int) $s['duration_min'], $passcode, Conference::settings()['meetingOptions'], self::observerUseCase());
        KitStore::update('sessions', $s['id'], ['meeting_id' => $created['meetingId'], 'passcode' => $created['passcode'] ?: $passcode]);
    }

    /**
     * The SDK join payload for a session: the demo token in demo mode, the account's own meeting in live mode. Roles:
     * host (moderator), guest (participant) and observer (the silent observer: the ghost toolbar; live: the owner's own
     * e-mail on a ghost_owner meeting, so Meet Hour hides them; demo: a visible guest named "<name> (observer)").
     */
    private function meetingJoin(string $sessionId, string $role, string $name, ?string $email, string $userId): array
    {
        $observer = $role === 'observer';
        $conf = $observer ? Conference::forObserver() : Conference::settings();
        $ui = Conference::uiConfig($conf);
        $config = Conference::configFor($conf);
        $conference = Conference::forJoin($conf);
        if ($observer) {
            // In the meeting itself: microphone and camera off from the start (the ghost toolbar has no buttons for them),
            // and in the mobile apps no invite, recording or live streaming.
            $conference['config'] = (object) array_merge($conf['config'], ['startWithAudioMuted' => true, 'startWithVideoMuted' => true]);
            $conference['featureFlags'] = array_merge($conference['featureFlags'], ['invite.enabled' => false, 'recording.enabled' => false, 'live-streaming.enabled' => false]);
            $name = Kit::mode() === 'demo' ? $name . ' (observer)' : $name;
        }
        $base = [
            'domain' => Kit::domain(), 'displayName' => $name, 'role' => $role,
            'scriptUrl' => Kit::apiBase() . '/libs/' . Kit::sdkRelease() . '/external_api.min.js', 'apiBase' => Kit::apiBase(),
            'conference' => $conference,
        ];
        if (Kit::mode() === 'demo') {
            // The demo token knows host and guest only (no ghost mode): the observer joins as a guest and is visible.
            $demoRole = $role === 'host' ? 'host' : 'guest';
            $s = $this->session($sessionId);
            $valid = $s['meeting_id'] && $s['demo_expires_at'] && Clock::ms($s['demo_expires_at']) > Clock::nowMs() + 30_000;
            try {
                $t = $this->meethour->demoToken($demoRole, $name, $valid ? $s['meeting_id'] : null, false, $conf['meetingOptions'], $ui, $conf['config']);
            } catch (MeetHourError $e) {
                if ($e->reason !== 'unknown_meeting') {
                    throw $e;
                }
                $t = $this->meethour->demoToken($demoRole, $name, null, false, $conf['meetingOptions'], $ui, $conf['config']);
            }
            KitStore::update('sessions', $s['id'], ['meeting_id' => $t['meeting_id'], 'passcode' => $t['passcode'], 'demo_expires_at' => $t['expires_at']]);
            // The conference the portal issued the token for (not MEETHOUR_CONFERENCE_DOMAIN).
            $domain = $t['domain'] ?: Kit::domain();

            return [...$base, 'domain' => $domain, 'meetingId' => $t['meeting_id'], 'jwt' => $t['jwt'], 'passcode' => $t['passcode'],
                'apiKey' => $t['api_key'] ?? '', 'demo' => true, 'expiresAt' => $t['expires_at'],
                'joinUrl' => self::joinUrl($domain, $t['meeting_id'], $t['passcode'], $t['jwt']),
                ...($observer ? ['observerVisible' => true] : [])];
        }
        $this->ensureMeeting($sessionId);
        $s = $this->session($sessionId);
        $jwt = match (true) {
            $observer => $this->meethour->observerToken($s['meeting_id'], $name, $ui, $config),
            $s['kind'] === 'webinar' => $this->meethour->webinarToken($s['meeting_id'], $role === 'host', $name, $email, $userId),
            default => $this->meethour->joinToken($s['meeting_id'], $userId, $name, $email, $role === 'host', $ui, $config),
        };

        return [...$base, 'meetingId' => $s['meeting_id'], 'jwt' => $jwt, 'passcode' => (string) $s['passcode'], 'apiKey' => Kit::apiKey(),
            'demo' => false, 'expiresAt' => Clock::iso(self::endsMs($s)),
            'joinUrl' => self::joinUrl(Kit::domain(), $s['meeting_id'], (string) $s['passcode'], $jwt),
            ...($observer ? ['observerVisible' => false] : [])];
    }

    private static function observerUseCase(): bool
    {
        return (bool) (Kit::useCase()['observer'] ?? false);
    }

    /** This person's own link to the meeting (browser or Meet Hour app): never share it, it carries their token. */
    public static function joinUrl(string $domain, string $meetingId, string $passcode, string $jwt): string
    {
        $query = array_filter(['pcode' => $passcode]) + ['mt' => $jwt];

        return 'https://' . $domain . '/' . rawurlencode($meetingId) . '?' . http_build_query($query);
    }

    // ---- Payments (contract › Use case features › Payments) ----------------------------------------------------

    /**
     * Pay for a booking: test payments mark it paid at once; with Stripe, a Checkout Session whose url the guest opens
     * (checkoutUrl). Already paid: the booking as it is, no new checkout.
     */
    public function pay(string $bookingId, ?string $token, mixed $returnUrl, string $origin): array
    {
        $b = $this->guestBooking($bookingId, $token);
        if (! $b['payment_status'] || $b['payment_status'] === 'none') {
            throw new KitError('no_payment', 'This booking needs no payment.', 409);
        }
        $b = $this->syncBookingPayment($b);
        if ($b['payment_status'] === 'paid') {
            return ['booking' => self::bookingOut($b)];
        }
        if (Kit::paymentProvider() === 'test') {
            $this->markBookingPaid($b['id']);

            return ['booking' => self::bookingOut($this->booking($b['id']))];
        }
        $label = (string) (Kit::payment()['label'] ?? '');
        $title = (string) $this->session($b['session_id'])['title'];
        $checkout = $this->stripe->createCheckout([
            'reference' => $b['id'], 'metadataKey' => 'booking_id', 'name' => $label !== '' ? "$label: $title" : $title,
            'unitAmount' => (int) $b['amount'], 'currency' => (string) $b['currency'], 'quantity' => 1, 'email' => (string) $b['email'],
            'returnUrl' => self::returnUrl($returnUrl, $origin, "/visit/{$b['id']}/waiting"),
        ]);
        KitStore::update('bookings', $b['id'], ['checkout_id' => $checkout['id'], 'updated_at' => Clock::now()]);

        return ['booking' => self::bookingOut($this->booking($b['id'])), 'checkoutUrl' => $checkout['url']];
    }

    /** GET /api/kit/products: the products for sale (use cases with payment.mode "products", else none). */
    public function products(string $origin): array
    {
        return ['products' => array_map(fn ($p) => [...$p, 'imageUrl' => str_starts_with($p['imageUrl'], '/') ? rtrim($origin, '/') . $p['imageUrl'] : $p['imageUrl']], Kit::products())];
    }

    /** Buy a product (or give): amount = price × quantity; the buyer reads the order back with its orderToken. */
    public function createOrder(array $input, string $origin): array
    {
        $productId = self::str($input['productId'] ?? '');
        $product = null;
        foreach (Kit::products() as $p) {
            if ($productId !== '' && $p['id'] === $productId) {
                $product = $p;
            }
        }
        if (! $product) {
            throw new KitError('not_found', 'This product was not found.', 404);
        }
        $raw = $input['quantity'] ?? null;
        $quantity = $raw === null ? 1 : filter_var($raw, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 10]]);
        if ($quantity === false || is_bool($raw)) {
            throw new KitError('invalid', 'Please choose a quantity from 1 to 10.', 422);
        }
        $name = mb_substr(trim(self::str($input['name'] ?? '')), 0, 60);
        $email = mb_strtolower(trim(self::str($input['email'] ?? '')));
        if ($name === '') {
            throw new KitError('invalid', 'Please enter your name.', 422);
        }
        if (! preg_match(self::EMAIL, $email)) {
            throw new KitError('invalid', 'Please enter a valid e-mail address.', 422);
        }
        $orderToken = self::base64url(random_bytes(32));
        $order = [
            'id' => self::id('o'), 'product_id' => $product['id'], 'product_name' => $product['name'], 'quantity' => $quantity,
            'amount' => $product['price'] * $quantity, 'currency' => $product['currency'], 'buyer_name' => $name, 'buyer_email' => $email,
            'status' => 'unpaid', 'created_at' => Clock::now(), 'token_hash' => self::hash($orderToken),
        ];
        KitStore::insert('orders', $order);
        if (Kit::paymentProvider() === 'test') {
            $this->markOrderPaid($order['id']);

            return ['order' => self::orderOut($this->order($order['id'])), 'orderToken' => $orderToken];
        }
        $checkout = $this->stripe->createCheckout([
            'reference' => $order['id'], 'metadataKey' => 'order_id', 'name' => $product['name'], 'unitAmount' => $product['price'],
            'currency' => $product['currency'], 'quantity' => $quantity, 'email' => $email,
            'returnUrl' => self::returnUrl($input['returnUrl'] ?? null, $origin, "/?order={$order['id']}"),
        ]);
        KitStore::update('orders', $order['id'], ['checkout_id' => $checkout['id']]);

        return ['order' => self::orderOut($this->order($order['id'])), 'orderToken' => $orderToken, 'checkoutUrl' => $checkout['url']];
    }

    private function order(string $id): ?array
    {
        return KitStore::one('SELECT * FROM orders WHERE id = ?', [$id]);
    }

    public function getOrder(string $orderId, ?string $token): array
    {
        $o = $this->order($orderId);
        if (! $o || $token === null || $token === '' || ! hash_equals($o['token_hash'], self::hash($token))) {
            throw new KitError('not_found', 'This order was not found.', 404);
        }
        if ($o['status'] === 'unpaid' && $o['checkout_id'] && Kit::paymentProvider() === 'stripe' && $this->checkoutPaid($o['checkout_id'])) {
            $this->markOrderPaid($o['id']);
            $o = $this->order($o['id']);
        }

        return ['order' => self::orderOut($o)];
    }

    /**
     * POST /api/webhooks/stripe: Stripe-Signature checked first (400 and nothing changed when it is wrong); a paid
     * checkout.session.completed marks its booking (metadata.booking_id) or order (metadata.order_id) paid.
     */
    public function receiveStripeWebhook(string $raw, ?string $signature): array
    {
        if (! Stripe::verifySignature($raw, $signature, Kit::stripeWebhookSecret(), intdiv(Clock::nowMs(), 1000))) {
            throw new KitError('bad_signature', 'The Stripe signature does not match.', 400);
        }
        $event = json_decode($raw, true);
        if (! is_array($event)) {
            throw new KitError('invalid', 'The webhook body is not JSON.', 400);
        }
        $object = is_array($event['data']['object'] ?? null) ? $event['data']['object'] : [];
        $type = $event['type'] ?? '';
        if (in_array($type, ['checkout.session.completed', 'checkout.session.async_payment_succeeded'], true) && ($object['payment_status'] ?? null) === 'paid') {
            $meta = is_array($object['metadata'] ?? null) ? $object['metadata'] : [];
            if (is_string($meta['booking_id'] ?? null)) {
                $this->markBookingPaid($meta['booking_id']);
            }
            if (is_string($meta['order_id'] ?? null)) {
                $this->markOrderPaid($meta['order_id']);
            }
        }

        return ['received' => true];
    }

    /** Without webhooks (local development): ask Stripe whether the booking's Checkout Session is paid. */
    private function syncBookingPayment(array $b): array
    {
        if ($b['payment_status'] === 'unpaid' && $b['checkout_id'] && Kit::paymentProvider() === 'stripe' && $this->checkoutPaid($b['checkout_id'])) {
            $this->markBookingPaid($b['id']);

            return $this->booking($b['id']);
        }

        return $b;
    }

    private function checkoutPaid(string $checkoutId): bool
    {
        try {
            return ($this->stripe->session($checkoutId)['payment_status'] ?? null) === 'paid';
        } catch (KitError) {
            return false; // Stripe not reachable: still unpaid; the next look asks again.
        }
    }

    private function markBookingPaid(string $id): void
    {
        KitStore::run("UPDATE bookings SET payment_status = 'paid', paid_at = ?, updated_at = ? WHERE id = ? AND payment_status = 'unpaid'", [Clock::now(), Clock::now(), $id]);
    }

    private function markOrderPaid(string $id): void
    {
        KitStore::run("UPDATE orders SET status = 'paid', paid_at = ? WHERE id = ? AND status = 'unpaid'", [Clock::now(), $id]);
    }

    /**
     * Where Stripe sends the buyer back: returnUrl when it is on this kit (KIT_PUBLIC_URL, else the address the
     * request came in on), otherwise the kit's own page for that booking or order.
     */
    private static function returnUrl(mixed $returnUrl, string $origin, string $fallbackPath): string
    {
        $base = Kit::publicUrl() ?: rtrim($origin, '/');
        if (is_string($returnUrl) && strlen($returnUrl) <= 2000 && ($returnUrl === $base || str_starts_with($returnUrl, $base . '/') || str_starts_with($returnUrl, $base . '?'))) {
            return $returnUrl;
        }

        return $base . $fallbackPath;
    }

    // ---- Host ------------------------------------------------------------------------------------------------------

    /** The kit_host cookie's value: a hash of the host code, never the code itself. */
    public static function hostCookieValue(): string
    {
        return self::hash(Kit::hostCode() . ':meethour-kit-host');
    }

    /** The host code (X-Host-Code, mobile) or the kit_host cookie (web). No host code configured: nobody. */
    public static function hostAllowed(?string $code, ?string $cookie): bool
    {
        $hostCode = Kit::hostCode();
        if ($hostCode === '') {
            return false;
        }

        return ($code !== null && hash_equals($hostCode, $code)) || ($cookie !== null && hash_equals(self::hostCookieValue(), $cookie));
    }

    public function overview(): array
    {
        $this->ensureSeeded();
        $now = Clock::nowMs();
        $waiting = [];
        foreach (KitStore::all("SELECT * FROM bookings WHERE status = 'waiting' ORDER BY created_at") as $b) {
            $s = $this->session($b['session_id']);
            if ($s && self::endsMs($s) > $now - 60 * 60_000) {
                $waiting[] = ['booking' => self::bookingOut($b), 'session' => self::sessionOut($s)];
            }
        }
        $upcoming = [];
        foreach (KitStore::all("SELECT * FROM sessions WHERE status != 'ended' ORDER BY starts_at") as $s) {
            if (self::endsMs($s) <= $now || count($upcoming) >= 20) {
                continue;
            }
            $bookings = KitStore::all("SELECT * FROM bookings WHERE session_id = ? AND status != 'cancelled' ORDER BY created_at", [$s['id']]);
            $upcoming[] = ['session' => self::sessionOut($s), 'bookings' => array_map(self::bookingOut(...), $bookings)];
        }
        $events = array_map(self::eventOut(...), KitStore::all('SELECT * FROM webhook_events ORDER BY seq DESC LIMIT 20'));
        $orders = array_map(self::orderOut(...), KitStore::all('SELECT * FROM orders ORDER BY created_at DESC, id DESC LIMIT 20'));

        return ['waiting' => $waiting, 'upcoming' => $upcoming, 'events' => $events, 'orders' => $orders, 'mode' => Kit::mode()];
    }

    public function createSession(array $input): array
    {
        $kind = Kit::sessionKind();
        $u = Kit::useCase();
        if ($kind !== 'group' && $kind !== 'webinar') {
            throw new KitError('invalid', 'This kit books sessions from free times instead.', 422);
        }
        $title = mb_substr(trim(self::str($input['title'] ?? '')), 0, 120);
        $ms = Clock::parse($input['startsAt'] ?? null);
        $durationMin = (int) max(5, min(480, self::num($input['durationMin'] ?? null) ?: $u['session']['durationMin']));
        $capacity = (int) max(1, min(10000, self::num($input['capacity'] ?? null) ?: $u['session']['capacity']));
        if ($title === '' || $ms === null || $ms < Clock::nowMs() - 60_000) {
            throw new KitError('invalid', 'Enter a title and a start time in the future.', 422);
        }
        $id = self::id('s');
        KitStore::insert('sessions', ['id' => $id, 'title' => $title, 'kind' => $kind, 'starts_at' => Clock::iso($ms), 'duration_min' => $durationMin,
            'capacity' => $capacity, 'status' => 'scheduled', 'created_at' => Clock::now()]);
        if (Kit::mode() === 'live') {
            $this->ensureMeeting($id);
        }

        return ['session' => self::sessionOut($this->session($id))];
    }

    public function admit(string $bookingId): array
    {
        $b = $this->booking($bookingId);
        if (! $b) {
            throw new KitError('not_found', 'This booking was not found.', 404);
        }
        KitStore::update('bookings', $b['id'], ['status' => 'admitted', 'updated_at' => Clock::now()]);

        return ['booking' => self::bookingOut($this->booking($b['id']))];
    }

    public function hostJoin(string $sessionId, mixed $name = null): array
    {
        $s = $this->session($sessionId);
        if (! $s) {
            throw new KitError('not_found', 'This session was not found.', 404);
        }
        $display = mb_substr(self::str($name) ?: Kit::useCase()['hostLabel'], 0, 60);
        $join = $this->meetingJoin($s['id'], 'host', $display, null, 'host');
        KitStore::update('sessions', $s['id'], ['status' => 'live']);

        return ['join' => $join];
    }

    /** Observe silently (use cases with observer: true): a join with the read-only ghost toolbar. */
    public function hostObserve(string $sessionId, mixed $name = null): array
    {
        if (! self::observerUseCase()) {
            throw new KitError('not_found', 'This kit has no silent observer.', 404);
        }
        $s = $this->session($sessionId);
        if (! $s) {
            throw new KitError('not_found', 'This session was not found.', 404);
        }
        $display = mb_substr(self::str($name) ?: Kit::useCase()['hostLabel'], 0, 48);

        return ['join' => $this->meetingJoin($s['id'], 'observer', $display, Kit::username(), 'observer')];
    }

    public function hostContacts(): array
    {
        if (Kit::mode() === 'demo') {
            return ['contacts' => array_map(fn ($n, $i) => ['id' => 'demo-' . ($i + 1), 'name' => $n, 'email' => mb_strtolower(explode(' ', $n)[0]) . '@example.com'],
                self::SAMPLE_NAMES, array_keys(self::SAMPLE_NAMES))];
        }

        return ['contacts' => $this->meethour->contacts()];
    }

    public function hostRecordings(): array
    {
        return ['recordings' => Kit::mode() === 'demo' ? [] : $this->meethour->recordings()];
    }

    // ---- Webhooks --------------------------------------------------------------------------------------------------

    /** Record a webhook from Meet Hour after checking its signature. */
    public function receiveWebhook(string $raw, ?string $signature): array
    {
        if (! MeetHour::verifySignature($raw, $signature, Kit::webhookSecret())) {
            throw new KitError('bad_signature', 'The webhook signature does not match.', 401);
        }
        $body = json_decode($raw);
        if (json_last_error() !== JSON_ERROR_NONE) {
            throw new KitError('invalid', 'The webhook body is not JSON.', 422);
        }
        $data = is_object($body) ? ($body->data ?? null) : null;
        $meetingId = is_object($data) ? self::str($data->meeting_id ?? $data->room ?? '') : '';
        $eventId = is_object($body) && isset($body->event_id) && is_scalar($body->event_id) ? (string) $body->event_id : self::id('e');
        $type = is_object($body) && isset($body->event_type) && is_scalar($body->event_type) ? (string) $body->event_type : 'unknown';

        KitStore::transaction(function () use ($eventId, $type, $meetingId, $data) {
            KitStore::insert('webhook_events', [
                'event_id' => mb_substr($eventId, 0, 128), 'type' => mb_substr($type, 0, 64), 'meeting_id' => mb_substr($meetingId, 0, 128),
                'received_at' => Clock::now(), 'verified' => 1,
                'data' => $data === null ? null : json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
            ]);
            // Keep the latest 200.
            KitStore::run('DELETE FROM webhook_events WHERE seq <= (SELECT seq FROM webhook_events ORDER BY seq DESC LIMIT 1 OFFSET 200)');
            if ($type === 'join_meeting' && $meetingId !== '') {
                KitStore::run("UPDATE sessions SET status = 'live' WHERE meeting_id = ?", [$meetingId]);
            }
        });

        return ['ok' => true];
    }

    /**
     * A signed sample event, sent to this kit's own receiver, so the host sees the webhook path work. Over HTTP when
     * the server can take a second request at the same time; PHP's single-worker development server cannot, so there
     * the signed body goes straight to the receiver (the same signature check).
     */
    public function webhookTest(string $receiverUrl, ?string $hostHeader = null): array
    {
        $body = (string) json_encode([
            'event_type' => 'test', 'event_id' => self::id('e'), 'timestamp' => intdiv(Clock::nowMs(), 1000),
            'data' => ['meeting_id' => 'TEST', 'message' => 'Webhook test from the kit'],
        ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        $signature = MeetHour::sign($body, Kit::webhookSecret());

        $delivered = false;
        if (! self::singleWorkerServer()) {
            try {
                $headers = ['Content-Type' => 'application/json', 'Accept' => 'application/json', 'X-Signature' => $signature];
                if ($hostHeader) {
                    $headers['Host'] = $hostHeader;
                }
                $res = $this->http->send('POST', $receiverUrl, $headers, $body, ['connectTimeout' => 3, 'timeout' => 10, 'verify' => false]);
                if (! $res->ok()) {
                    throw new KitError('webhook_failed', 'The test webhook was not accepted. Check MEETHOUR_WEBHOOK_SECRET.', 502);
                }
                $delivered = true;
            } catch (HttpUnreachable) {
                // The server cannot reach itself (proxy, container port): check the same signed body in-process.
            }
        }
        if (! $delivered) {
            try {
                $this->receiveWebhook($body, $signature);
            } catch (KitError) {
                throw new KitError('webhook_failed', 'The test webhook was not accepted. Check MEETHOUR_WEBHOOK_SECRET.', 502);
            }
        }
        $event = KitStore::one('SELECT * FROM webhook_events ORDER BY seq DESC LIMIT 1');

        return ['event' => $event ? self::eventOut($event) : null];
    }

    private static function singleWorkerServer(): bool
    {
        return PHP_SAPI === 'cli-server' && (int) (getenv('PHP_CLI_SERVER_WORKERS') ?: 1) < 2;
    }
}
