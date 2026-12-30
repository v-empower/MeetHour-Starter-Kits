<?php

namespace App\Support;

use App\Exceptions\KitError;
use App\Exceptions\MeetHourError;
use App\Models\Booking;
use App\Models\KitSession;
use App\Models\Order;
use App\Models\Setting;
use App\Models\WebhookEvent;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use JsonException;

/**
 * The kit API's logic (contract/kit-api.md): slots, sessions, bookings, waiting room, joining, payments (paid
 * bookings, products and orders), the silent observer, host dashboard, webhooks. The controllers in
 * app/Http/Controllers call these methods; nothing here knows about HTTP requests.
 */
class KitService
{
    public const SAMPLE_NAMES = ['Jordan Reyes', 'Priya Nair', 'Sam Okafor', 'Lena Fischer', 'Mateo García', 'Aiko Tanaka'];

    private const EMAIL = '/^[^\s@]+@[^\s@]+\.[^\s@]+$/u';

    public function __construct(private readonly MeetHour $meethour, private readonly Stripe $stripe) {}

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

    /** Run a change as one write transaction (SQLite's write lock is taken first, so checks see every booking). */
    private function write(callable $fn): mixed
    {
        return DB::transaction(function () use ($fn) {
            if (DB::getDriverName() === 'sqlite') {
                DB::table('settings')->where('key', '__write_lock')->update(['value' => null]);
            }

            return $fn();
        });
    }

    private function session(string $id): ?KitSession
    {
        return KitSession::query()->find($id);
    }

    // ---- Sample data -----------------------------------------------------------------------------------------------

    /** Sample data for demo mode (and the first run of group / webinar kits), relative to now. */
    public function ensureSeeded(): void
    {
        if (Setting::read('seeded')) {
            return;
        }
        $this->write(function () {
            if (Setting::read('seeded')) {
                return;
            }
            $u = Kit::useCase();
            $t = Kit::theme();
            $kind = Kit::sessionKind();
            $now = Time::nowMs();
            $start = fn (int $minutes) => Time::iso((int) ceil(($now + $minutes * 60_000) / 300_000) * 300_000);
            $mk = fn (string $title, int $minutes) => KitSession::query()->create([
                'id' => self::id('s'), 'title' => $title, 'kind' => $kind, 'starts_at' => $start($minutes),
                'duration_min' => $u['session']['durationMin'], 'capacity' => $u['session']['capacity'], 'status' => 'scheduled', 'created_at' => Time::iso($now),
            ]);
            // Sample bookings of paid use cases are paid already.
            $payment = Kit::paidBookings() ? Kit::payment() : null;
            $book = fn (KitSession $s, string $name, string $status) => Booking::query()->create([
                'id' => self::id('b'), 'session_id' => $s->id, 'name' => $name, 'email' => mb_strtolower(explode(' ', $name)[0]).'@example.com', 'notes' => '',
                'status' => $status, 'created_at' => Time::iso($now), 'updated_at' => Time::iso($now), 'token_hash' => self::hash(self::base64url(random_bytes(24))),
                'payment_status' => $payment ? 'paid' : 'none', 'amount' => $payment['price'] ?? null, 'currency' => $payment['currency'] ?? null,
                'paid_at' => $payment ? Time::iso($now) : null,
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
                    Order::query()->create([
                        'id' => self::id('o'), 'product_id' => $product['id'], 'product_name' => $product['name'], 'quantity' => 1, 'amount' => $product['price'],
                        'currency' => $product['currency'], 'buyer_name' => $name, 'buyer_email' => mb_strtolower(explode(' ', $name)[0]).'@example.com',
                        'status' => 'paid', 'created_at' => Time::iso($now - (2 - $i) * 60_000), 'paid_at' => Time::iso($now - (2 - $i) * 60_000),
                        'token_hash' => self::hash(self::base64url(random_bytes(24))),
                    ]);
                }
            }
            Setting::write('seeded', Time::iso($now));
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
        $weekday = Time::local(Time::zoned($date, 12, 0, $tz), $tz)->format('D');
        $taken = KitSession::query()->where('kind', 'slot')
            ->whereHas('bookings', fn ($q) => $q->where('status', '!=', 'cancelled'))
            ->pluck('starts_at')->flip();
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
        $list = KitSession::query()->whereIn('kind', ['group', 'webinar'])->where('status', '!=', 'ended')->orderBy('starts_at')->get()
            ->filter(fn (KitSession $s) => $s->endsAtMs() > $now)
            ->map(fn (KitSession $s) => $s->toPublic())->values()->all();

        return ['sessions' => $list];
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

        [$booking, $session] = $this->write(function () use ($input, $u, $kind, $name, $email, $guestToken, $payment) {
            $now = Time::nowMs();
            if ($kind === 'slot') {
                $ms = Time::parse($input['startsAt'] ?? null);
                $startsAt = $ms === null ? '' : Time::iso($ms);
                if ($startsAt === '' || $ms < $now || ! $this->slotOffered($startsAt)) {
                    throw new KitError('invalid_slot', 'Please pick one of the free times.', 422);
                }
                $clash = KitSession::query()->where('kind', 'slot')->where('starts_at', $startsAt)
                    ->whereHas('bookings', fn ($q) => $q->where('status', '!=', 'cancelled'))->exists();
                if ($clash) {
                    throw new KitError('taken', 'Someone just booked this time. Please pick another.', 409);
                }
                $session = KitSession::query()->create([
                    'id' => self::id('s'), 'title' => $u['shortName'], 'kind' => $kind, 'starts_at' => $startsAt,
                    'duration_min' => $u['session']['durationMin'], 'capacity' => 1, 'status' => 'scheduled', 'created_at' => Time::iso($now),
                ]);
            } elseif ($kind === 'queue') {
                $session = KitSession::query()->create([
                    'id' => self::id('s'), 'title' => $u['shortName'], 'kind' => $kind, 'starts_at' => Time::iso($now),
                    'duration_min' => $u['session']['durationMin'], 'capacity' => 1, 'status' => 'scheduled', 'created_at' => Time::iso($now),
                ]);
            } else {
                $session = KitSession::query()->where('id', self::str($input['sessionId'] ?? ''))->where('kind', $kind)->first();
                if (! $session || $session->endsAtMs() < $now) {
                    throw new KitError('not_found', 'This session is not available any more.', 404);
                }
                if ($session->activeBookingCount() >= $session->capacity) {
                    throw new KitError('full', $u['copy']['book']['full'] ?? 'This session is full.', 409);
                }
            }
            $booking = Booking::query()->create([
                'id' => self::id('b'), 'session_id' => $session->id, 'name' => $name, 'email' => $email,
                'notes' => mb_substr(trim(self::str($input['notes'] ?? '')), 0, 500),
                'status' => $kind === 'queue' ? 'waiting' : 'booked', 'created_at' => Time::iso($now), 'updated_at' => Time::iso($now),
                'token_hash' => self::hash($guestToken),
                'payment_status' => $payment ? 'unpaid' : 'none', 'amount' => $payment['price'] ?? null, 'currency' => $payment['currency'] ?? null,
            ]);

            return [$booking, $session];
        });

        if (Kit::mode() === 'live') {
            if ($kind === 'webinar') {
                $this->ensureMeeting($session->id);
                $meetingId = $this->session($session->id)?->meeting_id;
                if ($meetingId && $email !== '') {
                    try {
                        $this->meethour->addRegistrant($meetingId, $name, $email);
                    } catch (MeetHourError) {
                        // Registration on Meet Hour is a bonus (reminder e-mails); the kit's own booking stands.
                    }
                }
            } elseif ($kind === 'slot' || $kind === 'queue') {
                $this->ensureMeeting($session->id);
            }
        }

        return ['booking' => $booking->toPublic(), 'session' => $this->session($session->id)->toPublic(), 'guestToken' => $guestToken];
    }

    private function slotOffered(string $startsAt): bool
    {
        $local = Time::local(Time::ms($startsAt), Kit::timezone())->format('Y-m-d');

        return collect($this->slots($local)['slots'])->contains(fn ($s) => $s['startsAt'] === $startsAt);
    }

    private function guestBooking(string $bookingId, ?string $token): Booking
    {
        $b = Booking::query()->find($bookingId);
        if (! $b || $token === null || $token === '' || ! hash_equals($b->token_hash, self::hash($token))) {
            throw new KitError('not_found', 'This booking was not found.', 404);
        }

        return $b;
    }

    public function getBooking(string $bookingId, ?string $token): array
    {
        $b = $this->guestBooking($bookingId, $token);
        $this->syncBookingPayment($b);

        return ['booking' => $b->toPublic(), 'session' => $b->session->toPublic()];
    }

    public function checkin(string $bookingId, ?string $token): array
    {
        $b = $this->guestBooking($bookingId, $token);
        if ($b->status === 'booked') {
            $b->update(['status' => 'waiting', 'updated_at' => Time::now()]);
        }

        return ['booking' => $b->toPublic()];
    }

    public function join(string $bookingId, ?string $token): array
    {
        $b = $this->guestBooking($bookingId, $token);
        $s = $b->session;
        $u = Kit::useCase();
        $now = Time::nowMs();
        if ($b->status === 'cancelled') {
            throw new KitError('cancelled', 'This booking was cancelled.', 409);
        }
        $this->syncBookingPayment($b);
        if ($b->payment_status === 'unpaid') {
            throw new KitError('payment_required', $u['copy']['pay']['required'] ?? 'Please pay to join.', 402);
        }
        if ($u['admit'] && ! in_array($b->status, ['admitted', 'joined'], true)) {
            throw new KitError('not_admitted', 'Please wait to be let in.', 409);
        }
        if (! $u['admit'] && Kit::mode() === 'live') {
            if ($now < $s->startsAtMs() - Kit::joinEarlyMinutes() * 60_000) {
                throw new KitError('too_early', 'It is too early to join.', 409, ['startsAt' => $s->starts_at]);
            }
            if ($now > $s->endsAtMs()) {
                throw new KitError('ended', 'This session has ended.', 409);
            }
        }
        $join = $this->meetingJoin($s->id, 'guest', $b->name, $b->email, 'guest-'.$b->id);
        $b->update(['status' => 'joined', 'updated_at' => Time::now()]);

        return ['join' => $join];
    }

    /** Create the Meet Hour meeting for a session when it has none yet (live mode). */
    private function ensureMeeting(string $sessionId): void
    {
        $s = $this->session($sessionId);
        if ($s->meeting_id) {
            return;
        }
        $passcode = substr(preg_replace('/[^A-Za-z0-9]/', 'x', self::base64url(random_bytes(6))), 0, 8);
        $created = $s->kind === 'webinar'
            ? $this->meethour->scheduleWebinar($s->title, $s->startsAtMs(), $s->duration_min)
            : $this->meethour->scheduleMeeting($s->title, $s->startsAtMs(), $s->duration_min, $passcode, Conference::settings()['meetingOptions'], self::observerUseCase());
        $s->update(['meeting_id' => $created['meetingId'], 'passcode' => $created['passcode'] ?: $passcode]);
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
            $name = Kit::mode() === 'demo' ? $name.' (observer)' : $name;
        }
        $base = [
            'domain' => Kit::domain(), 'displayName' => $name, 'role' => $role,
            'scriptUrl' => Kit::apiBase().'/libs/'.Kit::sdkRelease().'/external_api.min.js', 'apiBase' => Kit::apiBase(),
            'conference' => $conference,
        ];
        if (Kit::mode() === 'demo') {
            // The demo token knows host and guest only (no ghost mode): the observer joins as a guest and is visible.
            $demoRole = $role === 'host' ? 'host' : 'guest';
            $s = $this->session($sessionId);
            $valid = $s->meeting_id && $s->demo_expires_at && Time::ms($s->demo_expires_at) > Time::nowMs() + 30_000;
            try {
                $t = $this->meethour->demoToken($demoRole, $name, $valid ? $s->meeting_id : null, false, $conf['meetingOptions'], $ui, $conf['config']);
            } catch (MeetHourError $e) {
                if ($e->reason !== 'unknown_meeting') {
                    throw $e;
                }
                $t = $this->meethour->demoToken($demoRole, $name, null, false, $conf['meetingOptions'], $ui, $conf['config']);
            }
            $s->update(['meeting_id' => $t['meeting_id'], 'passcode' => $t['passcode'], 'demo_expires_at' => $t['expires_at']]);

            return [...$base, 'domain' => $t['domain'] ?: Kit::domain(), 'meetingId' => $t['meeting_id'], 'jwt' => $t['jwt'], 'passcode' => $t['passcode'],
                'apiKey' => $t['api_key'] ?? '', 'demo' => true, 'expiresAt' => $t['expires_at'],
                'joinUrl' => self::joinUrl($t['domain'] ?: Kit::domain(), $t['meeting_id'], (string) $t['passcode'], $t['jwt']),
                ...($observer ? ['observerVisible' => true] : [])];
        }
        $this->ensureMeeting($sessionId);
        $s = $this->session($sessionId);
        $jwt = match (true) {
            $observer => $this->meethour->observerToken($s->meeting_id, $name, $ui, $config),
            $s->kind === 'webinar' => $this->meethour->webinarToken($s->meeting_id, $role === 'host', $name, $email, $userId),
            default => $this->meethour->joinToken($s->meeting_id, $userId, $name, $email, $role === 'host', $ui, $config),
        };

        return [...$base, 'meetingId' => $s->meeting_id, 'jwt' => $jwt, 'passcode' => (string) $s->passcode, 'apiKey' => Kit::apiKey(),
            'demo' => false, 'expiresAt' => Time::iso($s->endsAtMs()),
            'joinUrl' => self::joinUrl(Kit::domain(), $s->meeting_id, (string) $s->passcode, $jwt),
            ...($observer ? ['observerVisible' => false] : [])];
    }

    private static function observerUseCase(): bool
    {
        return (bool) (Kit::useCase()['observer'] ?? false);
    }

    // ---- Payments (contract › Use case features › Payments) ----------------------------------------------------

    /**
     * Pay for a booking: test payments mark it paid at once; with Stripe, a Checkout Session whose url the guest opens
     * (checkoutUrl). Already paid: the booking as it is, no new checkout.
     */
    public function pay(string $bookingId, ?string $token, mixed $returnUrl, string $origin): array
    {
        $b = $this->guestBooking($bookingId, $token);
        if ($b->payment_status === 'none' || ! $b->payment_status) {
            throw new KitError('no_payment', 'This booking needs no payment.', 409);
        }
        $this->syncBookingPayment($b);
        if ($b->payment_status === 'paid') {
            return ['booking' => $b->toPublic()];
        }
        if (Kit::paymentProvider() === 'test') {
            $this->markBookingPaid($b);

            return ['booking' => $b->refresh()->toPublic()];
        }
        $label = (string) (Kit::payment()['label'] ?? '');
        $title = (string) $b->session->title;
        $checkout = $this->stripe->createCheckout([
            'reference' => $b->id, 'metadataKey' => 'booking_id', 'name' => $label !== '' ? "$label: $title" : $title,
            'unitAmount' => (int) $b->amount, 'currency' => (string) $b->currency, 'quantity' => 1, 'email' => (string) $b->email,
            'returnUrl' => self::returnUrl($returnUrl, $origin, "/visit/{$b->id}/waiting"),
        ]);
        $b->update(['checkout_id' => $checkout['id'], 'updated_at' => Time::now()]);

        return ['booking' => $b->toPublic(), 'checkoutUrl' => $checkout['url']];
    }

    /** GET /api/kit/products: the products for sale (use cases with payment.mode "products", else none). */
    public function products(string $origin): array
    {
        return ['products' => array_map(fn ($p) => [...$p, 'imageUrl' => str_starts_with($p['imageUrl'], '/') ? rtrim($origin, '/').$p['imageUrl'] : $p['imageUrl']], Kit::products())];
    }

    /** Buy a product (or give): amount = price × quantity; the buyer reads the order back with its orderToken. */
    public function createOrder(array $input, string $origin): array
    {
        $productId = self::str($input['productId'] ?? '');
        $product = collect(Kit::products())->first(fn ($p) => $productId !== '' && $p['id'] === $productId);
        if (! $product) {
            throw new KitError('not_found', 'This product was not found.', 404);
        }
        $quantity = ($input['quantity'] ?? null) === null ? 1 : filter_var($input['quantity'], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 10]]);
        if ($quantity === false || is_bool($input['quantity'] ?? null)) {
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
        $order = Order::query()->create([
            'id' => self::id('o'), 'product_id' => $product['id'], 'product_name' => $product['name'], 'quantity' => $quantity,
            'amount' => $product['price'] * $quantity, 'currency' => $product['currency'], 'buyer_name' => $name, 'buyer_email' => $email,
            'status' => 'unpaid', 'created_at' => Time::now(), 'token_hash' => self::hash($orderToken),
        ]);
        if (Kit::paymentProvider() === 'test') {
            $this->markOrderPaid($order);

            return ['order' => $order->refresh()->toPublic(), 'orderToken' => $orderToken];
        }
        $checkout = $this->stripe->createCheckout([
            'reference' => $order->id, 'metadataKey' => 'order_id', 'name' => $product['name'], 'unitAmount' => $product['price'],
            'currency' => $product['currency'], 'quantity' => $quantity, 'email' => $email,
            'returnUrl' => self::returnUrl($input['returnUrl'] ?? null, $origin, "/?order={$order->id}"),
        ]);
        $order->update(['checkout_id' => $checkout['id']]);

        return ['order' => $order->toPublic(), 'orderToken' => $orderToken, 'checkoutUrl' => $checkout['url']];
    }

    public function getOrder(string $orderId, ?string $token): array
    {
        $o = Order::query()->find($orderId);
        if (! $o || $token === null || $token === '' || ! hash_equals($o->token_hash, self::hash($token))) {
            throw new KitError('not_found', 'This order was not found.', 404);
        }
        if ($o->status === 'unpaid' && $o->checkout_id && Kit::paymentProvider() === 'stripe') {
            if ($this->checkoutPaid($o->checkout_id)) {
                $this->markOrderPaid($o);
                $o->refresh();
            }
        }

        return ['order' => $o->toPublic()];
    }

    /**
     * POST /api/webhooks/stripe: Stripe-Signature checked first (400 and nothing changed when it is wrong); a paid
     * checkout.session.completed marks its booking (metadata.booking_id) or order (metadata.order_id) paid.
     */
    public function receiveStripeWebhook(string $raw, ?string $signature): array
    {
        if (! Stripe::verifySignature($raw, $signature, Kit::stripeWebhookSecret(), intdiv(Time::nowMs(), 1000))) {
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
            if (is_string($meta['booking_id'] ?? null) && ($b = Booking::query()->find($meta['booking_id']))) {
                $this->markBookingPaid($b);
            }
            if (is_string($meta['order_id'] ?? null) && ($o = Order::query()->find($meta['order_id']))) {
                $this->markOrderPaid($o);
            }
        }

        return ['received' => true];
    }

    /** Without webhooks (local development): ask Stripe whether the booking's Checkout Session is paid. */
    private function syncBookingPayment(Booking $b): void
    {
        if ($b->payment_status === 'unpaid' && $b->checkout_id && Kit::paymentProvider() === 'stripe' && $this->checkoutPaid($b->checkout_id)) {
            $this->markBookingPaid($b);
            $b->refresh();
        }
    }

    private function checkoutPaid(string $checkoutId): bool
    {
        try {
            return ($this->stripe->session($checkoutId)['payment_status'] ?? null) === 'paid';
        } catch (KitError) {
            return false; // Stripe not reachable: still unpaid; the next look asks again.
        }
    }

    private function markBookingPaid(Booking $b): void
    {
        Booking::query()->whereKey($b->id)->where('payment_status', 'unpaid')->update(['payment_status' => 'paid', 'paid_at' => Time::now(), 'updated_at' => Time::now()]);
    }

    private function markOrderPaid(Order $o): void
    {
        Order::query()->whereKey($o->id)->where('status', 'unpaid')->update(['status' => 'paid', 'paid_at' => Time::now()]);
    }

    /**
     * Where Stripe sends the buyer back: returnUrl when it is on this kit (KIT_PUBLIC_URL, else the address the
     * request came in on), otherwise the kit's own page for that booking or order.
     */
    private static function returnUrl(mixed $returnUrl, string $origin, string $fallbackPath): string
    {
        $base = Kit::publicUrl() ?: rtrim($origin, '/');
        if (is_string($returnUrl) && strlen($returnUrl) <= 2000 && ($returnUrl === $base || str_starts_with($returnUrl, $base.'/') || str_starts_with($returnUrl, $base.'?'))) {
            return $returnUrl;
        }

        return $base.$fallbackPath;
    }

    /** This person's own link to the meeting (browser or Meet Hour app): never share it, it carries their token. */
    public static function joinUrl(string $domain, string $meetingId, string $passcode, string $jwt): string
    {
        $query = array_filter(['pcode' => $passcode]) + ['mt' => $jwt];

        return 'https://'.$domain.'/'.rawurlencode($meetingId).'?'.http_build_query($query);
    }

    // ---- Host ------------------------------------------------------------------------------------------------------

    public static function hostCookieValue(): string
    {
        return self::hash(Kit::hostCode().':meethour-kit-host');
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
        $now = Time::nowMs();
        $waiting = Booking::query()->where('status', 'waiting')->with('session')->orderBy('created_at')->get()
            ->filter(fn (Booking $b) => $b->session && $b->session->endsAtMs() > $now - 60 * 60_000)
            ->map(fn (Booking $b) => ['booking' => $b->toPublic(), 'session' => $b->session->toPublic()])->values()->all();
        $upcoming = KitSession::query()->where('status', '!=', 'ended')->orderBy('starts_at')->get()
            ->filter(fn (KitSession $s) => $s->endsAtMs() > $now)->take(20)
            ->map(fn (KitSession $s) => [
                'session' => $s->toPublic(),
                'bookings' => $s->bookings()->where('status', '!=', 'cancelled')->orderBy('created_at')->get()->map(fn (Booking $b) => $b->toPublic())->all(),
            ])->values()->all();
        $events = WebhookEvent::query()->orderByDesc('seq')->limit(20)->get()->map(fn (WebhookEvent $e) => $e->toPublic())->all();
        $orders = Order::query()->orderByDesc('created_at')->orderByDesc('id')->limit(20)->get()->map(fn (Order $o) => $o->toPublic())->all();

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
        $ms = Time::parse($input['startsAt'] ?? null);
        $durationMin = (int) max(5, min(480, self::num($input['durationMin'] ?? null) ?: $u['session']['durationMin']));
        $capacity = (int) max(1, min(10000, self::num($input['capacity'] ?? null) ?: $u['session']['capacity']));
        if ($title === '' || $ms === null || $ms < Time::nowMs() - 60_000) {
            throw new KitError('invalid', 'Enter a title and a start time in the future.', 422);
        }
        $session = KitSession::query()->create([
            'id' => self::id('s'), 'title' => $title, 'kind' => $kind, 'starts_at' => Time::iso($ms), 'duration_min' => $durationMin,
            'capacity' => $capacity, 'status' => 'scheduled', 'created_at' => Time::now(),
        ]);
        if (Kit::mode() === 'live') {
            $this->ensureMeeting($session->id);
        }

        return ['session' => $this->session($session->id)->toPublic()];
    }

    public function admit(string $bookingId): array
    {
        $b = Booking::query()->find($bookingId);
        if (! $b) {
            throw new KitError('not_found', 'This booking was not found.', 404);
        }
        $b->update(['status' => 'admitted', 'updated_at' => Time::now()]);

        return ['booking' => $b->toPublic()];
    }

    public function hostJoin(string $sessionId, mixed $name = null): array
    {
        $s = $this->session($sessionId);
        if (! $s) {
            throw new KitError('not_found', 'This session was not found.', 404);
        }
        $display = mb_substr(self::str($name) ?: Kit::useCase()['hostLabel'], 0, 60);
        $join = $this->meetingJoin($s->id, 'host', $display, null, 'host');
        $s->refresh()->update(['status' => 'live']);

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

        return ['join' => $this->meetingJoin($s->id, 'observer', $display, Kit::username(), 'observer')];
    }

    public function hostContacts(): array
    {
        if (Kit::mode() === 'demo') {
            return ['contacts' => array_map(fn ($n, $i) => ['id' => 'demo-'.($i + 1), 'name' => $n, 'email' => mb_strtolower(explode(' ', $n)[0]).'@example.com'],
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
        try {
            $body = json_decode($raw, false, 512, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            throw new KitError('invalid', 'The webhook body is not JSON.', 422);
        }
        $data = is_object($body) ? ($body->data ?? null) : null;
        $meetingId = is_object($data) ? self::str($data->meeting_id ?? $data->room ?? '') : '';
        $eventId = is_object($body) && isset($body->event_id) && is_scalar($body->event_id) ? (string) $body->event_id : self::id('e');
        $type = is_object($body) && isset($body->event_type) && is_scalar($body->event_type) ? (string) $body->event_type : 'unknown';

        $this->write(function () use ($eventId, $type, $meetingId, $data) {
            WebhookEvent::query()->create([
                'event_id' => mb_substr($eventId, 0, 128), 'type' => mb_substr($type, 0, 64), 'meeting_id' => mb_substr($meetingId, 0, 128),
                'received_at' => Time::now(), 'verified' => true,
                'data' => $data === null ? null : json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
            ]);
            $keep = WebhookEvent::query()->orderByDesc('seq')->skip(200)->value('seq');
            if ($keep !== null) {
                WebhookEvent::query()->where('seq', '<=', $keep)->delete();
            }
            if ($type === 'join_meeting' && $meetingId !== '') {
                KitSession::query()->where('meeting_id', $meetingId)->update(['status' => 'live']);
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
        $body = json_encode([
            'event_type' => 'test', 'event_id' => self::id('e'), 'timestamp' => intdiv(Time::nowMs(), 1000),
            'data' => ['meeting_id' => 'TEST', 'message' => 'Webhook test from the kit'],
        ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        $signature = MeetHour::sign($body, Kit::webhookSecret());

        $delivered = false;
        if (! self::singleWorkerServer()) {
            try {
                $headers = ['X-Signature' => $signature, 'Accept' => 'application/json'];
                if ($hostHeader) {
                    $headers['Host'] = $hostHeader;
                }
                $res = Http::withHeaders($headers)->withBody($body, 'application/json')->connectTimeout(3)->timeout(10)->withoutVerifying()->post($receiverUrl);
                if (! $res->successful()) {
                    throw new KitError('webhook_failed', 'The test webhook was not accepted. Check MEETHOUR_WEBHOOK_SECRET.', 502);
                }
                $delivered = true;
            } catch (ConnectionException) {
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
        $event = WebhookEvent::query()->orderByDesc('seq')->first();

        return ['event' => $event?->toPublic()];
    }

    private static function singleWorkerServer(): bool
    {
        return PHP_SAPI === 'cli-server' && (int) (getenv('PHP_CLI_SERVER_WORKERS') ?: 1) < 2;
    }

    private static function str(mixed $v): string
    {
        return is_scalar($v) ? (string) $v : '';
    }

    private static function num(mixed $v): float
    {
        return is_numeric($v) ? (float) $v : 0.0;
    }
}
