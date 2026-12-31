<?php

declare(strict_types=1);

namespace App\Kit;

use Symfony\Contracts\HttpClient\Exception\TransportExceptionInterface;
use Symfony\Contracts\HttpClient\HttpClientInterface;

/**
 * The kit API's logic (contract/kit-api.md): slots, sessions, bookings, waiting room, joining, payments (paid
 * bookings, products and orders), the silent observer, host dashboard, webhooks. The controllers (src/Controller)
 * call these methods; nothing here knows about HTTP requests. Rows come from the store (src/Kit/Store.php) as arrays
 * with the column names; the *Out() methods turn them into the contract's JSON objects.
 */
final class KitService
{
    public const SAMPLE_NAMES = ['Jordan Reyes', 'Priya Nair', 'Sam Okafor', 'Lena Fischer', 'Mateo García', 'Aiko Tanaka'];

    private const EMAIL = '/^[^\s@]+@[^\s@]+\.[^\s@]+$/u';

    public function __construct(
        private readonly Kit $kit,
        private readonly Store $store,
        private readonly Conference $conference,
        private readonly MeetHour $meethour,
        private readonly Stripe $stripe,
        private readonly HttpClientInterface $http,
    ) {}

    // ---- Helpers ---------------------------------------------------------------------------------------------------

    public static function id(string $prefix): string
    {
        return $prefix.'_'.self::base64url(random_bytes(6));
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
        return $this->store->one('SELECT * FROM sessions WHERE id = ?', [$id]);
    }

    private function booking(string $id): ?array
    {
        return $this->store->one('SELECT * FROM bookings WHERE id = ?', [$id]);
    }

    private static function startsMs(array $s): int
    {
        return Time::ms($s['starts_at']);
    }

    private static function endsMs(array $s): int
    {
        return self::startsMs($s) + (int) $s['duration_min'] * 60_000;
    }

    private function activeBookings(string $sessionId): int
    {
        return (int) $this->store->value("SELECT COUNT(*) FROM bookings WHERE session_id = ? AND status != 'cancelled'", [$sessionId]);
    }

    // ---- What browsers and the mobile app see ----------------------------------------------------------------------

    public function sessionOut(array $s): array
    {
        $status = $s['status'] === 'scheduled' && self::endsMs($s) < Time::nowMs() ? 'ended' : $s['status'];

        return [
            'id' => $s['id'],
            'title' => $s['title'],
            'kind' => $s['kind'],
            'startsAt' => $s['starts_at'],
            'durationMin' => (int) $s['duration_min'],
            'capacity' => (int) $s['capacity'],
            'seatsLeft' => max(0, (int) $s['capacity'] - $this->activeBookings($s['id'])),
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
        if ($this->store->setting('seeded')) {
            return;
        }
        $this->store->transaction(function () {
            if ($this->store->setting('seeded')) {
                return;
            }
            $u = $this->kit->useCase();
            $t = $this->kit->theme();
            $kind = $this->kit->sessionKind();
            $now = Time::nowMs();
            $mk = function (string $title, int $minutes) use ($u, $kind, $now): array {
                $row = ['id' => self::id('s'), 'title' => $title, 'kind' => $kind, 'starts_at' => Time::iso((int) ceil(($now + $minutes * 60_000) / 300_000) * 300_000),
                    'duration_min' => $u['session']['durationMin'], 'capacity' => $u['session']['capacity'], 'status' => 'scheduled', 'created_at' => Time::iso($now)];
                $this->store->insert('sessions', $row);

                return $row;
            };
            // Sample bookings of paid use cases are paid already.
            $payment = $this->kit->paidBookings() ? $this->kit->payment() : null;
            $book = fn (array $s, string $name, string $status) => $this->store->insert('bookings', [
                'id' => self::id('b'), 'session_id' => $s['id'], 'name' => $name, 'email' => mb_strtolower(explode(' ', $name)[0]).'@example.com', 'notes' => '',
                'status' => $status, 'created_at' => Time::iso($now), 'updated_at' => Time::iso($now), 'token_hash' => self::hash(self::base64url(random_bytes(24))),
                'payment_status' => $payment ? 'paid' : 'none', 'amount' => $payment['price'] ?? null, 'currency' => $payment['currency'] ?? null,
                'paid_at' => $payment ? Time::iso($now) : null,
            ]);
            if ($this->kit->mode() === 'demo') {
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
                foreach (array_slice($this->kit->products(), 0, 2) as $i => $product) {
                    $name = self::SAMPLE_NAMES[3 + $i];
                    $at = Time::iso($now - (2 - $i) * 60_000);
                    $this->store->insert('orders', [
                        'id' => self::id('o'), 'product_id' => $product['id'], 'product_name' => $product['name'], 'quantity' => 1, 'amount' => $product['price'],
                        'currency' => $product['currency'], 'buyer_name' => $name, 'buyer_email' => mb_strtolower(explode(' ', $name)[0]).'@example.com',
                        'status' => 'paid', 'created_at' => $at, 'paid_at' => $at, 'token_hash' => self::hash(self::base64url(random_bytes(24))),
                    ]);
                }
            }
            $this->store->putSetting('seeded', Time::iso($now));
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
        $u = $this->kit->useCase();
        $tz = $this->kit->timezone();
        $duration = max(5, (int) $u['session']['durationMin']);
        $weekday = Time::local(Time::zoned($date, 12, 0, $tz), $tz)->format('D');
        $taken = array_flip(array_column($this->store->all(
            "SELECT DISTINCT s.starts_at FROM sessions s JOIN bookings b ON b.session_id = s.id WHERE s.kind = 'slot' AND b.status != 'cancelled'"
        ), 'starts_at'));
        $now = Time::nowMs();
        $out = [];
        if (! in_array($weekday, ['Sat', 'Sun'], true)) {
            for ($minutes = 9 * 60; $minutes + $duration <= 17 * 60; $minutes += $duration) {
                $t = Time::zoned($date, intdiv($minutes, 60), $minutes % 60, $tz);
                if ($t > $now) {
                    $out[] = ['startsAt' => Time::iso($t), 'available' => ! isset($taken[Time::iso($t)])];
                }
            }
        }

        return ['date' => $date, 'timezone' => $tz, 'slots' => $out];
    }

    /** Upcoming and live classes / webinars, soonest first. */
    public function sessions(): array
    {
        $this->ensureSeeded();
        $now = Time::nowMs();
        $rows = $this->store->all("SELECT * FROM sessions WHERE kind IN ('group', 'webinar') AND status != 'ended' ORDER BY starts_at");

        return ['sessions' => array_values(array_map($this->sessionOut(...), array_filter($rows, fn ($s) => self::endsMs($s) > $now)))];
    }

    public function createBooking(array $input): array
    {
        $this->ensureSeeded();
        $u = $this->kit->useCase();
        $kind = $this->kit->sessionKind();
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
        $payment = $this->kit->paidBookings() ? $this->kit->payment() : null;

        [$booking, $session] = $this->store->transaction(function () use ($input, $u, $kind, $name, $email, $guestToken, $payment) {
            $now = Time::nowMs();
            $newSession = fn (string $startsAt) => ['id' => self::id('s'), 'title' => $u['shortName'], 'kind' => $kind, 'starts_at' => $startsAt,
                'duration_min' => $u['session']['durationMin'], 'capacity' => 1, 'status' => 'scheduled', 'created_at' => Time::iso($now)];
            if ($kind === 'slot') {
                $ms = Time::parse($input['startsAt'] ?? null);
                $startsAt = $ms === null ? '' : Time::iso($ms);
                if ($startsAt === '' || $ms < $now || ! $this->slotOffered($startsAt)) {
                    throw new KitError('invalid_slot', 'Please pick one of the free times.', 422);
                }
                $clash = $this->store->value("SELECT 1 FROM sessions s JOIN bookings b ON b.session_id = s.id WHERE s.kind = 'slot' AND s.starts_at = ? AND b.status != 'cancelled' LIMIT 1", [$startsAt]);
                if ($clash) {
                    throw new KitError('taken', 'Someone just booked this time. Please pick another.', 409);
                }
                $session = $newSession($startsAt);
                $this->store->insert('sessions', $session);
            } elseif ($kind === 'queue') {
                $session = $newSession(Time::iso($now));
                $this->store->insert('sessions', $session);
            } else {
                $session = $this->store->one('SELECT * FROM sessions WHERE id = ? AND kind = ?', [self::str($input['sessionId'] ?? ''), $kind]);
                if (! $session || self::endsMs($session) < $now) {
                    throw new KitError('not_found', 'This session is not available any more.', 404);
                }
                if ($this->activeBookings($session['id']) >= (int) $session['capacity']) {
                    throw new KitError('full', $u['copy']['book']['full'] ?? 'This session is full.', 409);
                }
            }
            $booking = [
                'id' => self::id('b'), 'session_id' => $session['id'], 'name' => $name, 'email' => $email,
                'notes' => mb_substr(trim(self::str($input['notes'] ?? '')), 0, 500),
                'status' => $kind === 'queue' ? 'waiting' : 'booked', 'created_at' => Time::iso($now), 'updated_at' => Time::iso($now),
                'token_hash' => self::hash($guestToken),
                'payment_status' => $payment ? 'unpaid' : 'none', 'amount' => $payment['price'] ?? null, 'currency' => $payment['currency'] ?? null,
            ];
            $this->store->insert('bookings', $booking);

            return [$booking, $session];
        });

        // Live mode schedules the Meet Hour meeting at once (the host dashboard shows "Scheduled on Meet Hour").
        if ($this->kit->mode() === 'live') {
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

        return ['booking' => self::bookingOut($booking), 'session' => $this->sessionOut($this->session($session['id'])), 'guestToken' => $guestToken];
    }

    private function slotOffered(string $startsAt): bool
    {
        $local = Time::local(Time::ms($startsAt), $this->kit->timezone())->format('Y-m-d');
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

        return ['booking' => self::bookingOut($b), 'session' => $this->sessionOut($this->session($b['session_id']))];
    }

    public function checkin(string $bookingId, ?string $token): array
    {
        $b = $this->guestBooking($bookingId, $token);
        if ($b['status'] === 'booked') {
            $this->store->update('bookings', $b['id'], ['status' => 'waiting', 'updated_at' => Time::now()]);
            $b = $this->booking($b['id']);
        }

        return ['booking' => self::bookingOut($b)];
    }

    public function join(string $bookingId, ?string $token): array
    {
        $b = $this->guestBooking($bookingId, $token);
        $s = $this->session($b['session_id']);
        $u = $this->kit->useCase();
        $now = Time::nowMs();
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
        if (! $u['admit'] && $this->kit->mode() === 'live') {
            if ($now < self::startsMs($s) - $this->kit->joinEarlyMinutes() * 60_000) {
                throw new KitError('too_early', 'It is too early to join.', 409, ['startsAt' => $s['starts_at']]);
            }
            if ($now > self::endsMs($s)) {
                throw new KitError('ended', 'This session has ended.', 409);
            }
        }
        $join = $this->meetingJoin($s['id'], 'guest', $b['name'], $b['email'], 'guest-'.$b['id']);
        $this->store->update('bookings', $b['id'], ['status' => 'joined', 'updated_at' => Time::now()]);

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
            : $this->meethour->scheduleMeeting($s['title'], self::startsMs($s), (int) $s['duration_min'], $passcode, $this->conference->settings()['meetingOptions'], $this->observerUseCase());
        $this->store->update('sessions', $s['id'], ['meeting_id' => $created['meetingId'], 'passcode' => $created['passcode'] ?: $passcode]);
    }

    /**
     * The SDK join payload for a session: the demo token in demo mode, the account's own meeting in live mode. Roles:
     * host (moderator), guest (participant) and observer (the silent observer: the ghost toolbar; live: the owner's own
     * e-mail on a ghost_owner meeting, so Meet Hour hides them; demo: a visible guest named "<name> (observer)").
     */
    private function meetingJoin(string $sessionId, string $role, string $name, ?string $email, string $userId): array
    {
        $observer = $role === 'observer';
        $conf = $observer ? $this->conference->forObserver() : $this->conference->settings();
        $ui = $this->conference->uiConfig($conf);
        $config = $this->conference->configFor($conf);
        $conference = $this->conference->forJoin($conf);
        if ($observer) {
            // In the meeting itself: microphone and camera off from the start (the ghost toolbar has no buttons for them),
            // and in the mobile apps no invite, recording or live streaming.
            $conference['config'] = (object) array_merge($conf['config'], ['startWithAudioMuted' => true, 'startWithVideoMuted' => true]);
            $conference['featureFlags'] = array_merge($conference['featureFlags'], ['invite.enabled' => false, 'recording.enabled' => false, 'live-streaming.enabled' => false]);
            $name = $this->kit->mode() === 'demo' ? $name.' (observer)' : $name;
        }
        $base = [
            'domain' => $this->kit->domain(), 'displayName' => $name, 'role' => $role,
            'scriptUrl' => $this->kit->apiBase().'/libs/'.$this->kit->sdkRelease().'/external_api.min.js', 'apiBase' => $this->kit->apiBase(),
            'conference' => $conference,
        ];
        if ($this->kit->mode() === 'demo') {
            // The demo token knows host and guest only (no ghost mode): the observer joins as a guest and is visible.
            $demoRole = $role === 'host' ? 'host' : 'guest';
            $s = $this->session($sessionId);
            $valid = $s['meeting_id'] && $s['demo_expires_at'] && Time::ms($s['demo_expires_at']) > Time::nowMs() + 30_000;
            try {
                $t = $this->meethour->demoToken($demoRole, $name, $valid ? $s['meeting_id'] : null, false, $conf['meetingOptions'], $ui, $conf['config']);
            } catch (MeetHourError $e) {
                if ($e->reason !== 'unknown_meeting') {
                    throw $e;
                }
                $t = $this->meethour->demoToken($demoRole, $name, null, false, $conf['meetingOptions'], $ui, $conf['config']);
            }
            $this->store->update('sessions', $s['id'], ['meeting_id' => $t['meeting_id'], 'passcode' => $t['passcode'], 'demo_expires_at' => $t['expires_at']]);
            // The conference the portal issued the token for (not MEETHOUR_CONFERENCE_DOMAIN).
            $domain = $t['domain'] ?: $this->kit->domain();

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

        return [...$base, 'meetingId' => $s['meeting_id'], 'jwt' => $jwt, 'passcode' => (string) $s['passcode'], 'apiKey' => $this->kit->apiKey(),
            'demo' => false, 'expiresAt' => Time::iso(self::endsMs($s)),
            'joinUrl' => self::joinUrl($this->kit->domain(), $s['meeting_id'], (string) $s['passcode'], $jwt),
            ...($observer ? ['observerVisible' => false] : [])];
    }

    private function observerUseCase(): bool
    {
        return (bool) ($this->kit->useCase()['observer'] ?? false);
    }

    /** This person's own link to the meeting (browser or Meet Hour app): never share it, it carries their token. */
    public static function joinUrl(string $domain, string $meetingId, string $passcode, string $jwt): string
    {
        $query = array_filter(['pcode' => $passcode]) + ['mt' => $jwt];

        return 'https://'.$domain.'/'.rawurlencode($meetingId).'?'.http_build_query($query);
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
        if ($this->kit->paymentProvider() === 'test') {
            $this->markBookingPaid($b['id']);

            return ['booking' => self::bookingOut($this->booking($b['id']))];
        }
        $label = (string) ($this->kit->payment()['label'] ?? '');
        $title = (string) $this->session($b['session_id'])['title'];
        $checkout = $this->stripe->createCheckout([
            'reference' => $b['id'], 'metadataKey' => 'booking_id', 'name' => $label !== '' ? "$label: $title" : $title,
            'unitAmount' => (int) $b['amount'], 'currency' => (string) $b['currency'], 'quantity' => 1, 'email' => (string) $b['email'],
            'returnUrl' => $this->returnUrl($returnUrl, $origin, "/visit/{$b['id']}/waiting"),
        ]);
        $this->store->update('bookings', $b['id'], ['checkout_id' => $checkout['id'], 'updated_at' => Time::now()]);

        return ['booking' => self::bookingOut($this->booking($b['id'])), 'checkoutUrl' => $checkout['url']];
    }

    /** GET /api/kit/products: the products for sale (use cases with payment.mode "products", else none). */
    public function products(string $origin): array
    {
        return ['products' => array_map(fn ($p) => [...$p, 'imageUrl' => str_starts_with($p['imageUrl'], '/') ? rtrim($origin, '/').$p['imageUrl'] : $p['imageUrl']], $this->kit->products())];
    }

    /** Buy a product (or give): amount = price × quantity; the buyer reads the order back with its orderToken. */
    public function createOrder(array $input, string $origin): array
    {
        $productId = self::str($input['productId'] ?? '');
        $product = null;
        foreach ($this->kit->products() as $p) {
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
            'status' => 'unpaid', 'created_at' => Time::now(), 'token_hash' => self::hash($orderToken),
        ];
        $this->store->insert('orders', $order);
        if ($this->kit->paymentProvider() === 'test') {
            $this->markOrderPaid($order['id']);

            return ['order' => self::orderOut($this->order($order['id'])), 'orderToken' => $orderToken];
        }
        $checkout = $this->stripe->createCheckout([
            'reference' => $order['id'], 'metadataKey' => 'order_id', 'name' => $product['name'], 'unitAmount' => $product['price'],
            'currency' => $product['currency'], 'quantity' => $quantity, 'email' => $email,
            'returnUrl' => $this->returnUrl($input['returnUrl'] ?? null, $origin, "/?order={$order['id']}"),
        ]);
        $this->store->update('orders', $order['id'], ['checkout_id' => $checkout['id']]);

        return ['order' => self::orderOut($this->order($order['id'])), 'orderToken' => $orderToken, 'checkoutUrl' => $checkout['url']];
    }

    private function order(string $id): ?array
    {
        return $this->store->one('SELECT * FROM orders WHERE id = ?', [$id]);
    }

    public function getOrder(string $orderId, ?string $token): array
    {
        $o = $this->order($orderId);
        if (! $o || $token === null || $token === '' || ! hash_equals($o['token_hash'], self::hash($token))) {
            throw new KitError('not_found', 'This order was not found.', 404);
        }
        if ($o['status'] === 'unpaid' && $o['checkout_id'] && $this->kit->paymentProvider() === 'stripe' && $this->checkoutPaid($o['checkout_id'])) {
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
        if (! Stripe::verifySignature($raw, $signature, $this->kit->stripeWebhookSecret(), intdiv(Time::nowMs(), 1000))) {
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
        if ($b['payment_status'] === 'unpaid' && $b['checkout_id'] && $this->kit->paymentProvider() === 'stripe' && $this->checkoutPaid($b['checkout_id'])) {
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
        $this->store->run("UPDATE bookings SET payment_status = 'paid', paid_at = ?, updated_at = ? WHERE id = ? AND payment_status = 'unpaid'", [Time::now(), Time::now(), $id]);
    }

    private function markOrderPaid(string $id): void
    {
        $this->store->run("UPDATE orders SET status = 'paid', paid_at = ? WHERE id = ? AND status = 'unpaid'", [Time::now(), $id]);
    }

    /**
     * Where Stripe sends the buyer back: returnUrl when it is on this kit (KIT_PUBLIC_URL, else the address the
     * request came in on), otherwise the kit's own page for that booking or order.
     */
    private function returnUrl(mixed $returnUrl, string $origin, string $fallbackPath): string
    {
        $base = $this->kit->publicUrl() ?: rtrim($origin, '/');
        if (is_string($returnUrl) && strlen($returnUrl) <= 2000 && ($returnUrl === $base || str_starts_with($returnUrl, $base.'/') || str_starts_with($returnUrl, $base.'?'))) {
            return $returnUrl;
        }

        return $base.$fallbackPath;
    }

    // ---- Host ------------------------------------------------------------------------------------------------------

    /** The kit_host cookie's value: a hash of the host code, never the code itself. */
    public function hostCookieValue(): string
    {
        return self::hash($this->kit->hostCode().':meethour-kit-host');
    }

    /** The host code (X-Host-Code, mobile) or the kit_host cookie (web). No host code configured: nobody. */
    public function hostAllowed(?string $code, ?string $cookie): bool
    {
        $hostCode = $this->kit->hostCode();
        if ($hostCode === '') {
            return false;
        }

        return ($code !== null && hash_equals($hostCode, $code)) || ($cookie !== null && hash_equals($this->hostCookieValue(), $cookie));
    }

    public function overview(): array
    {
        $this->ensureSeeded();
        $now = Time::nowMs();
        $waiting = [];
        foreach ($this->store->all("SELECT * FROM bookings WHERE status = 'waiting' ORDER BY created_at") as $b) {
            $s = $this->session($b['session_id']);
            if ($s && self::endsMs($s) > $now - 60 * 60_000) {
                $waiting[] = ['booking' => self::bookingOut($b), 'session' => $this->sessionOut($s)];
            }
        }
        $upcoming = [];
        foreach ($this->store->all("SELECT * FROM sessions WHERE status != 'ended' ORDER BY starts_at") as $s) {
            if (self::endsMs($s) <= $now || count($upcoming) >= 20) {
                continue;
            }
            $bookings = $this->store->all("SELECT * FROM bookings WHERE session_id = ? AND status != 'cancelled' ORDER BY created_at", [$s['id']]);
            $upcoming[] = ['session' => $this->sessionOut($s), 'bookings' => array_map(self::bookingOut(...), $bookings)];
        }
        $events = array_map(self::eventOut(...), $this->store->all('SELECT * FROM webhook_events ORDER BY seq DESC LIMIT 20'));
        $orders = array_map(self::orderOut(...), $this->store->all('SELECT * FROM orders ORDER BY created_at DESC, id DESC LIMIT 20'));

        return ['waiting' => $waiting, 'upcoming' => $upcoming, 'events' => $events, 'orders' => $orders, 'mode' => $this->kit->mode()];
    }

    public function createSession(array $input): array
    {
        $kind = $this->kit->sessionKind();
        $u = $this->kit->useCase();
        if ($kind !== 'group' && $kind !== 'webinar') {
            throw new KitError('invalid', 'This kit books sessions from free times instead.', 422);
        }
        $title = mb_substr(trim(self::str($input['title'] ?? '')), 0, 120);
        $ms = Time::parse($input['startsAt'] ?? null);
        $durationMin = (int) max(5, min(480, self::num($input['durationMin'] ?? null) ?: $u['session']['durationMin']));
        $capacity = (int) max(1, min(10000, self::num($input['capacity'] ?? null) ?: $u['session']['capacity']));
        if ($title === '' || $ms === null || $ms < Time::nowMs() - 60_000) {
            throw new KitError('invalid', 'Enter a title and a start time in the future.', 422);
        }
        $id = self::id('s');
        $this->store->insert('sessions', ['id' => $id, 'title' => $title, 'kind' => $kind, 'starts_at' => Time::iso($ms), 'duration_min' => $durationMin,
            'capacity' => $capacity, 'status' => 'scheduled', 'created_at' => Time::now()]);
        if ($this->kit->mode() === 'live') {
            $this->ensureMeeting($id);
        }

        return ['session' => $this->sessionOut($this->session($id))];
    }

    public function admit(string $bookingId): array
    {
        $b = $this->booking($bookingId);
        if (! $b) {
            throw new KitError('not_found', 'This booking was not found.', 404);
        }
        $this->store->update('bookings', $b['id'], ['status' => 'admitted', 'updated_at' => Time::now()]);

        return ['booking' => self::bookingOut($this->booking($b['id']))];
    }

    public function hostJoin(string $sessionId, mixed $name = null): array
    {
        $s = $this->session($sessionId);
        if (! $s) {
            throw new KitError('not_found', 'This session was not found.', 404);
        }
        $display = mb_substr(self::str($name) ?: $this->kit->useCase()['hostLabel'], 0, 60);
        $join = $this->meetingJoin($s['id'], 'host', $display, null, 'host');
        $this->store->update('sessions', $s['id'], ['status' => 'live']);

        return ['join' => $join];
    }

    /** Observe silently (use cases with observer: true): a join with the read-only ghost toolbar. */
    public function hostObserve(string $sessionId, mixed $name = null): array
    {
        if (! $this->observerUseCase()) {
            throw new KitError('not_found', 'This kit has no silent observer.', 404);
        }
        $s = $this->session($sessionId);
        if (! $s) {
            throw new KitError('not_found', 'This session was not found.', 404);
        }
        $display = mb_substr(self::str($name) ?: $this->kit->useCase()['hostLabel'], 0, 48);

        return ['join' => $this->meetingJoin($s['id'], 'observer', $display, $this->kit->username(), 'observer')];
    }

    public function hostContacts(): array
    {
        if ($this->kit->mode() === 'demo') {
            return ['contacts' => array_map(fn ($n, $i) => ['id' => 'demo-'.($i + 1), 'name' => $n, 'email' => mb_strtolower(explode(' ', $n)[0]).'@example.com'],
                self::SAMPLE_NAMES, array_keys(self::SAMPLE_NAMES))];
        }

        return ['contacts' => $this->meethour->contacts()];
    }

    public function hostRecordings(): array
    {
        return ['recordings' => $this->kit->mode() === 'demo' ? [] : $this->meethour->recordings()];
    }

    // ---- Webhooks --------------------------------------------------------------------------------------------------

    /** Record a webhook from Meet Hour after checking its signature. */
    public function receiveWebhook(string $raw, ?string $signature): array
    {
        if (! MeetHour::verifySignature($raw, $signature, $this->kit->webhookSecret())) {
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

        $this->store->transaction(function () use ($eventId, $type, $meetingId, $data) {
            $this->store->insert('webhook_events', [
                'event_id' => mb_substr($eventId, 0, 128), 'type' => mb_substr($type, 0, 64), 'meeting_id' => mb_substr($meetingId, 0, 128),
                'received_at' => Time::now(), 'verified' => 1,
                'data' => $data === null ? null : json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
            ]);
            // Keep the latest 200.
            $this->store->run('DELETE FROM webhook_events WHERE seq <= (SELECT seq FROM webhook_events ORDER BY seq DESC LIMIT 1 OFFSET 200)');
            if ($type === 'join_meeting' && $meetingId !== '') {
                $this->store->run("UPDATE sessions SET status = 'live' WHERE meeting_id = ?", [$meetingId]);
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
            'event_type' => 'test', 'event_id' => self::id('e'), 'timestamp' => intdiv(Time::nowMs(), 1000),
            'data' => ['meeting_id' => 'TEST', 'message' => 'Webhook test from the kit'],
        ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        $signature = MeetHour::sign($body, $this->kit->webhookSecret());

        $delivered = false;
        if (! self::singleWorkerServer()) {
            try {
                $headers = ['Content-Type' => 'application/json', 'Accept' => 'application/json', 'X-Signature' => $signature];
                if ($hostHeader) {
                    $headers['Host'] = $hostHeader;
                }
                $res = $this->http->request('POST', $receiverUrl, ['headers' => $headers, 'body' => $body, 'timeout' => 3, 'max_duration' => 10,
                    'verify_peer' => false, 'verify_host' => false]);
                $status = $res->getStatusCode();
                if ($status < 200 || $status >= 300) {
                    throw new KitError('webhook_failed', 'The test webhook was not accepted. Check MEETHOUR_WEBHOOK_SECRET.', 502);
                }
                $delivered = true;
            } catch (TransportExceptionInterface) {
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
        $event = $this->store->one('SELECT * FROM webhook_events ORDER BY seq DESC LIMIT 1');

        return ['event' => $event ? self::eventOut($event) : null];
    }

    private static function singleWorkerServer(): bool
    {
        return PHP_SAPI === 'cli-server' && (int) (getenv('PHP_CLI_SERVER_WORKERS') ?: 1) < 2;
    }
}
