<?php

declare(strict_types=1);

namespace App\Libraries;

use App\Exceptions\MeetHourError;
use App\Libraries\Http\HttpClient;
use App\Libraries\Http\HttpResponse;
use App\Libraries\Http\HttpUnreachable;
use App\Models\KitStore;

/**
 * Meet Hour API v1.2 client for the kit backend: access token, schedule meeting, join token (getjwt), webinars,
 * contacts, recordings, the demo token, and the webhook signature. JSON over HTTPS with CodeIgniter's CURLRequest
 * (App\Libraries\Http\CurlHttp); no SDK needed.
 * API reference: https://portal.meethour.io/docs/api
 * SDK catalogue: https://github.com/v-empower/MeetHour-Web-MobileSDKs
 */
final class MeetHour
{
    private const USER_AGENT = 'meethour-starter-kit-codeigniter/1.0';

    /** Schedule Meeting options the demo meetings accept. */
    public const DEMO_OPTIONS = ['ALLOW_GUEST', 'ENABLE_LOBBY', 'WHITE_BOARD', 'LIVEPAD', 'ENABLE_BREAKOUT_ROOMS', 'DISABLE_SCREEN_SHARING_FOR_GUEST', 'MUTE_PARTICIPANTS'];

    public function __construct(private readonly HttpClient $http) {}

    /** POST to the Meet Hour API with the account's access token; Meet Hour's own errors become MeetHourError. */
    public function post(string $path, array $body, bool $auth = true): array
    {
        $headers = ['Accept' => 'application/json', 'Content-Type' => 'application/json', 'User-Agent' => self::USER_AGENT];
        if ($auth) {
            $headers['Authorization'] = 'Bearer ' . $this->accessToken();
        }
        $res = $this->send(Kit::apiBase() . '/' . ltrim($path, '/'), $body, $headers);
        $json = $res->json();
        if ($json === null) {
            throw new MeetHourError("Meet Hour answered HTTP {$res->status} without JSON", 502);
        }
        if (! $res->ok() || ($json['success'] ?? null) === false) {
            $message = is_string($json['message'] ?? null) && $json['message'] !== '' ? $json['message'] : "Meet Hour answered HTTP {$res->status}";
            throw new MeetHourError($message, $res->status >= 400 ? $res->status : 502, $json['code'] ?? null, $json);
        }

        return $json;
    }

    /** OAuth password grant with the account in .env; kept (in the kit's store) until a minute before it expires. */
    public function accessToken(): string
    {
        $key = 'meethour-token:' . hash('sha256', Kit::apiBase() . '|' . Kit::clientId() . '|' . Kit::username());
        $kept = KitStore::setting($key);
        if (is_array($kept) && is_string($kept['token'] ?? null) && ($kept['expires'] ?? 0) > Clock::nowMs()) {
            return $kept['token'];
        }
        $json = $this->post('oauth/token', [
            'grant_type' => 'password', 'client_id' => Kit::clientId(), 'client_secret' => Kit::clientSecret(),
            'username' => Kit::username(), 'password' => Kit::password(), 'scope' => '',
        ], false);
        if (empty($json['access_token']) || ! is_string($json['access_token'])) {
            throw new MeetHourError('No access token in the Meet Hour answer', 502);
        }
        $ttl = (int) ($json['expires_in'] ?? 3600) ?: 3600;
        KitStore::putSetting($key, ['token' => $json['access_token'], 'expires' => Clock::nowMs() + max(1, $ttl - 60) * 1000]);

        return $json['access_token'];
    }

    /** Date parts Meet Hour's schedule API takes, in the kit's time zone. */
    public static function scheduleParts(int $startsAtMs, string $timeZone): array
    {
        $t = Clock::local($startsAtMs, $timeZone);

        return ['meeting_date' => $t->format('d-m-Y'), 'meeting_time' => $t->format('h:i'), 'meeting_meridiem' => $t->format('A')];
    }

    /**
     * Schedule a meeting on the account, with no attendees (nobody is added to the Meet Hour contacts). $ghostOwner
     * (silent observer use cases): ghost_owner 1, so a token issued for the owner's own e-mail joins in Ghost mode.
     *
     * @return array{meetingId: string, passcode: string}
     */
    public function scheduleMeeting(string $title, int $startsAtMs, int $durationMin, string $passcode, array $options = [], bool $ghostOwner = false): array
    {
        $tz = Kit::timezone();
        $body = [
            'meeting_name' => $title, 'agenda' => $title, 'passcode' => $passcode, ...self::scheduleParts($startsAtMs, $tz), 'timezone' => $tz,
            'duration_hr' => intdiv($durationMin, 60), 'duration_min' => $durationMin % 60,
            'options' => count($options) ? array_values($options) : ['ALLOW_GUEST'], 'is_show_portal' => 0, 'send_calendar_invite' => 0,
        ];
        if ($ghostOwner) {
            $body['ghost_owner'] = 1;
        }
        $json = $this->post('api/v1.2/meeting/schedulemeeting', $body);

        return ['meetingId' => (string) ($json['data']['meeting_id'] ?? ''), 'passcode' => (string) ($json['data']['passcode'] ?? $passcode)];
    }

    /**
     * Generate JWT for an app user (no Meet Hour contact needed): the kit's own person id, name and e-mail, and the role
     * the kit server decides (moderator for the host, participant for everyone else). The token is requested with the
     * meeting owner's access token, which is what lets Meet Hour make an app user a moderator. Also sends the kit's
     * Conference UI Settings (ui_config) and, when the kit uses its own, Config Settings (config).
     */
    public function joinToken(string $meetingId, string $userId, string $name, ?string $email, bool $host, ?array $ui = null, ?array $config = null): string
    {
        $body = ['meeting_id' => $meetingId, 'app_user_id' => $userId, 'app_user_name' => $name, 'app_user_email' => $email ?? '', 'is_host' => $host ? 1 : 0,
            'role' => $host ? 'moderator' : 'participant'];
        if ($ui) {
            $body['ui_config'] = (object) $ui;
        }
        if ($config) {
            $body['config'] = (object) $config;
        }

        return (string) ($this->post('api/v1.2/getjwt', $body)['jwt'] ?? '');
    }

    /**
     * The silent observer's token (Generate JWT): app user "observer" with the meeting owner's own e-mail
     * (MEETHOUR_USERNAME) as moderator. On a meeting scheduled with ghost_owner, Meet Hour marks this token GHOST_MODE
     * (the observer is not shown); ui_config carries the read-only ghost toolbar.
     */
    public function observerToken(string $meetingId, string $name, array $ui, ?array $config = null): string
    {
        $body = ['meeting_id' => $meetingId, 'app_user_id' => 'observer', 'app_user_name' => $name, 'app_user_email' => Kit::username(), 'is_host' => 1,
            'role' => 'moderator', 'ui_config' => (object) $ui];
        if ($config) {
            $body['config'] = (object) $config;
        }

        return (string) ($this->post('api/v1.2/getjwt', $body)['jwt'] ?? '');
    }

    /** @return array{meetingId: string, passcode: string} */
    public function scheduleWebinar(string $title, int $startsAtMs, int $durationMin): array
    {
        $tz = Kit::timezone();
        $json = $this->post('api/v1.2/webinar/schedule', [
            'title' => $title, 'topic' => $title,
            'startAt' => Clock::local($startsAtMs, $tz)->format('Y-m-d H:i'),
            'endAt' => Clock::local($startsAtMs + $durationMin * 60_000, $tz)->format('Y-m-d H:i'),
            'timezone' => $tz,
        ]);

        return ['meetingId' => (string) ($json['room'] ?? $json['meeting']['meeting_id'] ?? ''), 'passcode' => ''];
    }

    public function addRegistrant(string $meetingId, string $name, string $email): void
    {
        $parts = explode(' ', $name);
        $first = array_shift($parts);
        $this->post('api/v1.2/webinar/registrants/create', ['meeting_id' => $meetingId, 'first_name' => $first, 'last_name' => implode(' ', $parts), 'email' => $email]);
    }

    public function webinarToken(string $meetingId, bool $host, string $name, ?string $email, string $userId): string
    {
        $body = ['room' => $meetingId, 'role' => $host ? 'moderator' : 'visitor', 'name' => $name];
        if ($email !== null) {
            $body['email'] = $email;
        }
        $body['user_id'] = $userId;

        return (string) ($this->post('api/v1.2/webinar/token', $body)['jwt'] ?? '');
    }

    /** @return list<array{id: string, name: string, email: string}> */
    public function contacts(): array
    {
        $json = $this->post('api/v1.2/customer/contacts', ['limit' => 50, 'page' => 1]);
        $list = array_values(array_filter(is_array($json['contacts'] ?? null) ? $json['contacts'] : [], 'is_array'));

        return array_map(fn ($c) => [
            'id' => (string) ($c['id'] ?? ''),
            'name' => implode(' ', array_filter([$c['first_name'] ?? null, $c['last_name'] ?? null])),
            'email' => (string) ($c['email'] ?? ''),
        ], $list);
    }

    /** @return list<array{name: string, date: string, duration: string, meetingId: string}> */
    public function recordings(): array
    {
        $json = $this->post('api/v1.2/customer/videorecordinglist', ['limit' => 20, 'page' => 1]);
        $out = [];
        foreach ($json as $key => $list) {
            // meethour_recordings, dropbox_recordings, ... : every list of recordings in the answer.
            if (! is_string($key) || ! str_ends_with($key, 'recordings') || ! is_array($list) || ! array_is_list($list)) {
                continue;
            }
            foreach ($list as $r) {
                if (is_array($r)) {
                    $out[] = [
                        'name' => (string) ($r['recording_name'] ?? $r['name'] ?? 'Recording'),
                        'date' => (string) ($r['recording_date'] ?? ''),
                        'duration' => (string) ($r['duration'] ?? ''),
                        'meetingId' => (string) ($r['meeting_id'] ?? ''),
                    ];
                }
            }
        }

        return $out;
    }

    /**
     * Demo mode: a token for a short test meeting from the Meet Hour portal (no keys needed).
     *
     * @return array{meeting_id: string, passcode: string, jwt: string, domain: string, api_key: ?string, expires_at: string, starts_at: ?string}
     */
    public function demoToken(string $role, string $name, ?string $meetingId = null, bool $lobby = false, array $options = [], ?array $ui = null, ?array $config = null): array
    {
        $body = ['role' => $role, 'name' => $name];
        if ($meetingId !== null) {
            $body['meeting_id'] = $meetingId;
        }
        $body['lobby'] = $lobby;
        if ($ui !== null) {
            $body['ui_config'] = (object) $ui;
        }
        if ($config !== null) {
            $body['config'] = (object) $config;
        }
        $body['options'] = array_values(array_filter($options, fn ($o) => in_array($o, self::DEMO_OPTIONS, true)));
        $res = $this->send(Kit::demoUrl(), $body, ['Accept' => 'application/json', 'Content-Type' => 'application/json', 'User-Agent' => self::USER_AGENT]);
        $json = $res->json();
        if (! $res->ok() || empty($json['success'])) {
            $reason = $json['reason'] ?? ($res->status === 404 && $json === null ? 'unavailable' : 'failed');
            // The portal's own reason text when it gives one (demo off, meeting ended); otherwise a plain sentence.
            $message = isset($json['reason']) && is_string($json['message'] ?? null) && $json['message'] !== '' ? $json['message'] : 'Demo meetings are not available right now.';
            throw new MeetHourError($message, $res->status === 404 && $reason === 'unknown_meeting' ? 404 : 503, $reason, $json);
        }

        return [
            'meeting_id' => (string) ($json['meeting_id'] ?? ''),
            'passcode' => (string) ($json['passcode'] ?? ''),
            'jwt' => (string) ($json['jwt'] ?? ''),
            'domain' => (string) ($json['domain'] ?? ''),
            'api_key' => isset($json['api_key']) ? (string) $json['api_key'] : null,
            'expires_at' => (string) ($json['expires_at'] ?? ''),
            'starts_at' => isset($json['starts_at']) ? (string) $json['starts_at'] : null,
        ];
    }

    /** Webhook signature: lowercase hex HMAC-SHA256 of the raw body with the signing secret. */
    public static function sign(string $rawBody, string $secret): string
    {
        return hash_hmac('sha256', $rawBody, $secret);
    }

    /** Compared in constant time; no secret or no signature never matches. */
    public static function verifySignature(string $rawBody, ?string $signature, string $secret): bool
    {
        if ($signature === null || trim($signature) === '' || $secret === '') {
            return false;
        }

        return hash_equals(self::sign($rawBody, $secret), strtolower(trim($signature)));
    }

    private function send(string $url, array $body, array $headers): HttpResponse
    {
        try {
            return $this->http->send('POST', $url, $headers, json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));
        } catch (HttpUnreachable) {
            throw new MeetHourError('Meet Hour could not be reached. Check the internet connection and MEETHOUR_API_BASE.', 503, 'unreachable');
        }
    }
}
