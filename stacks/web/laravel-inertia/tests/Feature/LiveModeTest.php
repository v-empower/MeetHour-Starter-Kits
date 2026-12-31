<?php

namespace Tests\Feature;

use App\Support\Conference;
use App\Support\Kit;
use App\Support\MeetHour;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/** Live mode: the Meet Hour API v1.2 calls and their payloads (contract/kit-api.md › Meet Hour calls). */
class LiveModeTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->liveMode();
    }

    public function test_schedules_the_meeting_with_the_use_case_options_and_sends_ui_config_to_generate_jwt(): void
    {
        $this->fakeLive();
        ['booking' => $booking] = $this->kit()->createBooking(['name' => 'Jordan Reyes', 'email' => 'jordan@example.com', 'startsAt' => $this->firstFreeSlot()]);
        $schedule = $this->sent('schedulemeeting');
        $this->assertSame(Kit::useCase()['conference']['meeting_options'], $schedule['options']);
        $this->assertMatchesRegularExpression('/^\d{2}-\d{2}-\d{4}$/', $schedule['meeting_date']);
        $this->assertMatchesRegularExpression('/^\d{2}:\d{2}$/', $schedule['meeting_time']);
        $this->assertContains($schedule['meeting_meridiem'], ['AM', 'PM']);
        $this->assertSame('UTC', $schedule['timezone']);
        $this->assertSame(0, $schedule['duration_hr']);
        $this->assertSame(30, $schedule['duration_min']);
        $this->assertSame(0, $schedule['is_show_portal']);
        $this->assertSame(0, $schedule['send_calendar_invite']);
        $this->assertSame('Telehealth', $schedule['meeting_name']);
        $this->assertMatchesRegularExpression('/^[A-Za-z0-9]{8}$/', $schedule['passcode']);

        $host = $this->kit()->hostJoin($booking['sessionId'])['join'];
        $this->assertSame('live-jwt', $host['jwt']);
        $this->assertSame('MHR1', $host['meetingId']);
        $this->assertSame('pw', $host['passcode']);
        $jwt = $this->sent('getjwt');
        $this->assertSame('MHR1', $jwt['meeting_id']);
        $this->assertSame(1, $jwt['is_host']);
        $this->assertSame('host', $jwt['app_user_id']);
        $this->assertSame('moderator', $jwt['role']);
        $this->assertArrayNotHasKey('contact_id', $jwt);
        $this->assertSame('https://meethour.io/MHR1?pcode=pw&mt=live-jwt', $host['joinUrl']);
        $this->assertSame('Clinician', $jwt['app_user_name']);
        $this->assertSame(Kit::useCase()['conference']['toolbar'], $jwt['ui_config']['TOOLBAR_BUTTONS']);
        $this->assertSame('true', $jwt['ui_config']['applyMeetingSettings']);
        $this->assertArrayNotHasKey('config', $jwt); // the account's Config Settings apply

        Http::assertSent(fn ($r) => str_contains($r->url(), 'getjwt') && $r->hasHeader('Authorization', 'Bearer at'));
    }

    public function test_sends_config_to_generate_jwt_when_the_host_picks_the_kits_config_settings(): void
    {
        $this->fakeLive();
        Conference::saveHostChoice(['configSource' => 'kit', 'config' => ['customResolution' => '1080']]);
        $r = $this->kit()->createBooking(['name' => 'Jordan Reyes', 'email' => 'jordan@example.com', 'startsAt' => $this->firstFreeSlot()]);
        $this->kit()->admit($r['booking']['id']);
        $this->kit()->join($r['booking']['id'], $r['guestToken']);
        $jwt = $this->sent('getjwt');
        $this->assertSame('1080', $jwt['config']['customResolution']);
        $this->assertSame(0, $jwt['is_host']);
        $this->assertSame('guest-'.$r['booking']['id'], $jwt['app_user_id']);
        $this->assertSame('jordan@example.com', $jwt['app_user_email']);
        $this->assertSame('participant', $jwt['role']);
    }

    public function test_people_join_as_app_users_with_no_contact_and_guests_cannot_ask_for_moderator(): void
    {
        $this->fakeLive();
        $r = $this->kit()->createBooking(['name' => 'Priya Nair', 'email' => 'priya@example.com', 'startsAt' => $this->firstFreeSlot()]);
        $this->kit()->admit($r['booking']['id']);
        // A guest asking the API for the host role or another id gets neither: both come from the booking.
        $this->postJson('/api/kit/bookings/'.$r['booking']['id'].'/join', ['role' => 'host', 'userId' => 'host', 'is_host' => 1], ['X-Booking-Token' => $r['guestToken']])->assertOk();
        $jwt = $this->sent('getjwt');
        $this->assertSame(0, $jwt['is_host']);
        $this->assertSame('participant', $jwt['role']);
        $this->assertSame('guest-'.$r['booking']['id'], $jwt['app_user_id']);
        $this->assertArrayNotHasKey('attend', $this->sent('schedulemeeting'));
        Http::assertNotSent(fn ($req) => str_contains($req->url(), 'addcontact'));
    }

    public function test_keeps_the_access_token_until_it_expires(): void
    {
        $this->fakeLive();
        $mh = app(MeetHour::class);
        $mh->accessToken();
        $mh->accessToken();
        $this->assertCount(1, collect(Http::recorded())->filter(fn ($pair) => str_contains($pair[0]->url(), 'oauth/token')));
        $token = $this->sent('oauth/token');
        $this->assertSame(['grant_type' => 'password', 'client_id' => 'id', 'client_secret' => 's', 'username' => 'u', 'password' => 'p', 'scope' => ''], $token);
    }

    public function test_schedule_parts_in_the_kit_time_zone(): void
    {
        $ms = strtotime('2026-12-30 23:30:00 UTC') * 1000;
        $this->assertSame(['meeting_date' => '30-12-2026', 'meeting_time' => '11:30', 'meeting_meridiem' => 'PM'], MeetHour::scheduleParts($ms, 'UTC'));
        $this->assertSame(['meeting_date' => '31-12-2026', 'meeting_time' => '12:30', 'meeting_meridiem' => 'AM'], MeetHour::scheduleParts($ms, 'Europe/Berlin'));
        $this->assertSame(['meeting_date' => '31-12-2026', 'meeting_time' => '05:00', 'meeting_meridiem' => 'AM'], MeetHour::scheduleParts($ms, 'Asia/Kolkata'));
    }

    public function test_webinars_schedule_register_and_join_with_webinar_tokens(): void
    {
        $this->useCase('webinar');
        $this->fakeLive([
            'api.meethour.test/api/v1.2/webinar/schedule' => Http::response(['success' => true, 'room' => 'WEB1']),
            'api.meethour.test/api/v1.2/webinar/registrants/create' => Http::response(['success' => true]),
            'api.meethour.test/api/v1.2/webinar/token' => Http::response(['success' => true, 'jwt' => 'webinar-jwt']),
        ]);
        $start = now()->addDay()->startOfHour()->toIso8601ZuluString();
        $session = $this->postJson('/api/kit/host/sessions', ['title' => 'Launch day', 'startsAt' => $start, 'durationMin' => 90, 'capacity' => 200], $this->signHost())
            ->assertCreated()->assertJsonPath('session.hasMeeting', true)->json('session');
        $schedule = $this->sent('webinar/schedule');
        $this->assertSame('Launch day', $schedule['title']);
        $this->assertSame(now()->addDay()->startOfHour()->format('Y-m-d H:i'), $schedule['startAt']);
        $this->assertSame(now()->addDay()->startOfHour()->addMinutes(90)->format('Y-m-d H:i'), $schedule['endAt']);

        $r = $this->kit()->createBooking(['name' => 'Priya Nair Rao', 'email' => 'priya@example.com', 'sessionId' => $session['id']]);
        $this->assertSame(['meeting_id' => 'WEB1', 'first_name' => 'Priya', 'last_name' => 'Nair Rao', 'email' => 'priya@example.com'], $this->sent('registrants/create'));

        $this->kit()->hostJoin($session['id']);
        $this->assertSame(['room' => 'WEB1', 'role' => 'moderator', 'name' => 'Organiser', 'user_id' => 'host'], $this->sent('webinar/token'));
        $this->travelTo(now()->addDay()->startOfHour());
        $join = $this->kit()->join($r['booking']['id'], $r['guestToken'])['join'];
        $this->assertSame('webinar-jwt', $join['jwt']);
        $this->assertSame(['room' => 'WEB1', 'role' => 'visitor', 'name' => 'Priya Nair Rao', 'email' => 'priya@example.com', 'user_id' => 'guest-'.$r['booking']['id']], $this->sent('webinar/token'));
    }

    public function test_contacts_and_recordings_come_from_meet_hour(): void
    {
        $this->fakeLive([
            'api.meethour.test/api/v1.2/customer/contacts' => Http::response(['success' => true, 'contacts' => [['id' => 7, 'first_name' => 'Ada', 'last_name' => 'Lovelace', 'email' => 'ada@example.com'], ['id' => 8, 'first_name' => 'Solo', 'last_name' => null, 'email' => 's@example.com']]]),
            'api.meethour.test/api/v1.2/customer/videorecordinglist' => Http::response(['success' => true, 'meethour_recordings' => [['recording_name' => 'Class 1', 'recording_date' => '2026-12-29', 'duration' => '00:45:00', 'meeting_id' => 'MHR1']], 'dropbox_recordings' => [['name' => 'Backup']], 'total' => 2]),
        ]);
        $this->getJson('/api/kit/host/contacts', $this->signHost())->assertOk()->assertExactJson(['contacts' => [
            ['id' => '7', 'name' => 'Ada Lovelace', 'email' => 'ada@example.com'], ['id' => '8', 'name' => 'Solo', 'email' => 's@example.com'],
        ]]);
        $this->assertSame(['limit' => 50, 'page' => 1], $this->sent('customer/contacts'));
        $this->getJson('/api/kit/host/recordings', $this->signHost())->assertOk()->assertExactJson(['recordings' => [
            ['name' => 'Class 1', 'date' => '2026-12-29', 'duration' => '00:45:00', 'meetingId' => 'MHR1'], ['name' => 'Backup', 'date' => '', 'duration' => '', 'meetingId' => ''],
        ]]);
        $this->assertSame(['limit' => 20, 'page' => 1], $this->sent('videorecordinglist'));
    }

    public function test_meet_hour_errors_answer_502_meethour(): void
    {
        $this->fakeLive(['api.meethour.test/api/v1.2/meeting/schedulemeeting' => Http::response(['success' => false, 'message' => 'Your plan does not allow this.', 'code' => 403], 200)]);
        $this->postJson('/api/kit/bookings', ['name' => 'Jordan', 'email' => 'jordan@example.com', 'startsAt' => $this->firstFreeSlot()])
            ->assertStatus(502)->assertJson(['error' => 'meethour', 'message' => 'Your plan does not allow this.', 'code' => 403]);
    }

    public function test_the_host_code_is_required_in_live_mode(): void
    {
        config(['kit.host_access_code' => '']);
        $this->postJson('/api/kit/host/login', ['code' => ''])->assertStatus(401)->assertJson(['error' => 'host_auth']);
        $this->postJson('/api/kit/host/login', ['code' => 'demo'])->assertStatus(401);
        $this->getJson('/api/kit/config')->assertJsonPath('hostCodeHint', null)->assertJsonPath('mode', 'live');
    }
}
