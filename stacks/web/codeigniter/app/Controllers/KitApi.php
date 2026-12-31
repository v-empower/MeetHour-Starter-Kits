<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Exceptions\KitError;
use App\Exceptions\MeetHourError;
use App\Libraries\Clock;
use App\Libraries\Conference;
use App\Libraries\Json;
use App\Libraries\Kit;
use App\Libraries\KitService;
use App\Models\KitStore;
use CodeIgniter\HTTP\ResponseInterface;
use Throwable;

/**
 * The kit API (contract/kit-api.md, 1.1) under /api/kit. Every answer is JSON and never cached; the logic is in
 * App\Libraries\KitService. Kit errors answer { error, message } with their status (App\Exceptions\KitError,
 * MeetHourError); anything unexpected answers 500 { error: "server" } and is logged.
 */
class KitApi extends BaseController
{
    private KitService $kit;

    /**
     * Every action runs here, so an exception becomes a JSON answer instead of an HTML error page.
     *
     * @param string $method
     */
    public function _remap($method, ...$params): ResponseInterface
    {
        $this->kit = service('kit');

        try {
            return $this->{$method}(...$params);
        } catch (KitError|MeetHourError $e) {
            return $e->getResponse();
        } catch (Throwable $e) {
            log_message('error', $e::class . ': ' . $e->getMessage() . ' at ' . $e->getFile() . ':' . $e->getLine());

            return Json::error('server', 'Something went wrong. Please try again.', 500);
        }
    }

    // ---- Public endpoints -------------------------------------------------------------------------------------------

    public function health(): ResponseInterface
    {
        return Json::response(['ok' => true, 'mode' => Kit::mode(), 'theme' => Kit::theme()['key'], 'useCase' => Kit::useCase()['key'], 'version' => Kit::catalog()['version']]);
    }

    public function config(): ResponseInterface
    {
        $theme    = Kit::theme();
        $photo    = (string) ($theme['photo'] ?? '');
        $photoUrl = preg_match('#^https?://#', $photo) ? $photo : $this->origin() . '/' . ltrim($photo, '/');

        return Json::response([
            'mode'    => Kit::mode(),
            'appName' => Kit::appName(),
            'theme'   => [...$theme, 'photoUrl' => $photoUrl],
            'useCase' => Kit::useCase(),
            // my-brand kits: the brand as used (KIT_BRAND_* over kit.config.json "brand"); other themes: null.
            'brand'        => $theme['key'] === 'my-brand' ? ['name' => $theme['name'], 'logo' => $theme['logo'] ?? null, 'colors' => $theme['colors']] : null,
            'conference'   => ['domain' => Kit::domain()],
            'hostCodeHint' => Kit::mode() === 'demo' ? Kit::hostCode() : null,
            'timezone'     => Kit::timezone(),
            // { provider: stripe|test, mode: booking|products, price, currency, label }, or null (no payments).
            'payments' => Kit::payments(),
        ]);
    }

    public function slots(): ResponseInterface
    {
        $date = $this->request->getGet('date');

        return Json::response($this->kit->slots(is_string($date) ? $date : ''));
    }

    public function sessions(): ResponseInterface
    {
        return Json::response($this->kit->sessions());
    }

    public function createBooking(): ResponseInterface
    {
        return Json::response($this->kit->createBooking($this->input()), 201);
    }

    public function booking(string $id): ResponseInterface
    {
        return Json::response($this->kit->getBooking($id, $this->bookingToken()));
    }

    public function checkin(string $id): ResponseInterface
    {
        return Json::response($this->kit->checkin($id, $this->bookingToken()));
    }

    public function join(string $id): ResponseInterface
    {
        return Json::response($this->kit->join($id, $this->bookingToken()));
    }

    public function pay(string $id): ResponseInterface
    {
        return Json::response($this->kit->pay($id, $this->bookingToken(), $this->input()['returnUrl'] ?? null, $this->origin()));
    }

    public function products(): ResponseInterface
    {
        return Json::response($this->kit->products($this->origin()));
    }

    public function createOrder(): ResponseInterface
    {
        return Json::response($this->kit->createOrder($this->input(), $this->origin()), 201);
    }

    public function order(string $id): ResponseInterface
    {
        return Json::response($this->kit->getOrder($id, $this->header('X-Order-Token')));
    }

    // ---- Host -------------------------------------------------------------------------------------------------------

    public function hostLogin(): ResponseInterface
    {
        if ($this->tooManyTries()) {
            return Json::error('too_many', 'Too many tries. Please wait a minute and try again.', 429);
        }
        $code = $this->input()['code'] ?? '';
        if (! KitService::hostAllowed(is_scalar($code) ? (string) $code : '', null)) {
            throw new KitError('host_auth', 'That host code is not right.', 401);
        }
        // httpOnly, SameSite=Lax, 12 hours; the value is a hash of the host code, never the code itself. Secure on
        // HTTPS (also behind a proxy when KIT_PUBLIC_URL is https).
        $secure = $this->request->isSecure() || str_starts_with(Kit::publicUrl(), 'https://');
        $this->response->setCookie('kit_host', KitService::hostCookieValue(), 12 * 3600, '', '/', '', $secure, true, 'Lax');

        return Json::response(['ok' => true]);
    }

    public function hostLogout(): ResponseInterface
    {
        $this->response->deleteCookie('kit_host');

        return Json::response(['ok' => true]);
    }

    public function overview(): ResponseInterface
    {
        return Json::response($this->kit->overview());
    }

    public function createSession(): ResponseInterface
    {
        return Json::response($this->kit->createSession($this->input()), 201);
    }

    public function admit(string $id): ResponseInterface
    {
        return Json::response($this->kit->admit($id));
    }

    public function hostJoin(string $id): ResponseInterface
    {
        return Json::response($this->kit->hostJoin($id, $this->input()['name'] ?? null));
    }

    public function hostObserve(string $id): ResponseInterface
    {
        return Json::response($this->kit->hostObserve($id, $this->input()['name'] ?? null));
    }

    public function contacts(): ResponseInterface
    {
        return Json::response($this->kit->hostContacts());
    }

    public function recordings(): ResponseInterface
    {
        return Json::response($this->kit->hostRecordings());
    }

    public function webhookTest(): ResponseInterface
    {
        // This server's own address (the port it listens on, not the one a proxy or Docker maps), with the Host the
        // browser used, so name-based servers route it to this app.
        $port     = (int) ($this->request->getServer('SERVER_PORT') ?? 80);
        $receiver = ($this->request->isSecure() ? 'https' : 'http') . '://127.0.0.1:' . $port . '/api/webhooks/meethour';

        return Json::response($this->kit->webhookTest($receiver, $this->header('Host')));
    }

    public function conference(): ResponseInterface
    {
        $catalog = Kit::catalog()['conference'];

        return Json::response(['settings' => Conference::present(Conference::settings()), 'toolbar' => $catalog['toolbar'], 'configOptions' => $catalog['configOptions'], 'mode' => Kit::mode()]);
    }

    public function saveConference(): ResponseInterface
    {
        return Json::response(['settings' => Conference::present(Conference::saveHostChoice($this->input()))]);
    }

    public function resetConference(): ResponseInterface
    {
        return Json::response(['settings' => Conference::present(Conference::resetHostChoice())]);
    }

    public function notFound(): ResponseInterface
    {
        return Json::error('not_found', 'No such kit API route.', 404);
    }

    // ---- Request helpers --------------------------------------------------------------------------------------------

    /** The JSON body as an array; anything that is not a JSON object counts as {}. */
    private function input(): array
    {
        $body = (string) $this->request->getBody();
        $data = json_decode($body !== '' ? $body : '{}', true);

        return is_array($data) && ! array_is_list($data) ? $data : [];
    }

    /** A request header, or null when it is missing or empty. */
    private function header(string $name): ?string
    {
        $value = $this->request->getHeaderLine($name);

        return $value === '' ? null : $value;
    }

    /** X-Booking-Token, or ?token= (the guest's private link). */
    private function bookingToken(): ?string
    {
        $query = $this->request->getGet('token');

        return $this->header('X-Booking-Token') ?? (is_string($query) && $query !== '' ? $query : null);
    }

    /** KIT_PUBLIC_URL, else the address the request came in on. */
    private function origin(): string
    {
        if (Kit::publicUrl() !== '') {
            return Kit::publicUrl();
        }
        $host = $this->header('Host') ?? ($this->request->getServer('SERVER_NAME') ?? 'localhost') . ':' . ($this->request->getServer('SERVER_PORT') ?? '80');

        return ($this->request->isSecure() ? 'https' : 'http') . '://' . $host;
    }

    /** At most 30 sign-in tries a minute from one address. */
    private function tooManyTries(): bool
    {
        $minute = intdiv(Clock::nowMs(), 60_000);
        $key    = 'login-tries:' . hash('sha256', $this->request->getIPAddress()) . ':' . $minute;

        return KitStore::transaction(static function () use ($key, $minute) {
            KitStore::run("DELETE FROM settings WHERE key LIKE 'login-tries:%' AND key NOT LIKE ?", ['%:' . $minute]);
            $tries = (int) KitStore::setting($key, 0) + 1;
            KitStore::putSetting($key, $tries);

            return $tries > 30;
        });
    }
}
