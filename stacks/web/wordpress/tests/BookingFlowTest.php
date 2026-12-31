<?php

declare(strict_types=1);

namespace Tests;

use MeetHour\StarterKit\Settings;
use MeetHour\StarterKit\Kit;
use MeetHour\StarterKit\MeetHourError;
use MeetHour\StarterKit\Store;
use MeetHour\StarterKit\Time;

/** Booking, waiting room, admit and join (demo mode unless said otherwise). */
final class BookingFlowTest extends TestCase
{
    public function test_books_a_free_slot_waits_is_admitted_and_joins_a_demo_meeting_with_the_kit_settings(): void
    {
        $this->fakeDemo();
        $slot = $this->firstFreeSlot();
        ['booking' => $booking, 'guestToken' => $token] = $this->kit()->createBooking(['name' => 'Jordan Reyes', 'email' => 'jordan@example.com', 'startsAt' => $slot]);
        $this->assertSame('booked', $booking['status']);
        $this->expectKitError(fn () => $this->kit()->createBooking(['name' => 'Sam', 'email' => 'sam@example.com', 'startsAt' => $slot]), 'taken', 409);
        $this->expectKitError(fn () => $this->kit()->join($booking['id'], $token), 'not_admitted', 409);
        $this->expectKitError(fn () => $this->kit()->join($booking['id'], 'wrong-token'), 'not_found', 404);
        $this->assertSame('waiting', $this->kit()->checkin($booking['id'], $token)['booking']['status']);
        $this->assertSame('admitted', $this->kit()->admit($booking['id'])['booking']['status']);

        $join = $this->kit()->join($booking['id'], $token)['join'];
        $this->assertSame('MH26123099', $join['meetingId']);
        $this->assertTrue($join['demo']);
        $this->assertSame('guest', $join['role']);
        $this->assertSame('Jordan Reyes', $join['displayName']);
        $this->assertSame('https://api.meethour.io/libs/v2.4.6/external_api.min.js', $join['scriptUrl']);
        $this->assertSame(Kit::useCase()['conference']['toolbar'], $join['conference']['toolbar']);
        $this->assertSame('joined', Store::value('SELECT status FROM bookings WHERE id = ?', [$booking['id']]));

        $sent = $this->http->last('demo/token');
        $this->assertSame('guest', $sent['role']);
        $this->assertSame(Kit::useCase()['conference']['toolbar'], $sent['ui_config']['TOOLBAR_BUTTONS']);
        $this->assertSame('true', $sent['ui_config']['applyMeetingSettings']);
        $this->assertTrue($sent['config']['prejoinPageEnabled']);
        $this->assertContains('ALLOW_GUEST', $sent['options']);
        $this->assertArrayNotHasKey('meeting_id', $sent); // a new demo meeting
        $this->assertFalse($sent['lobby']);

        // The host joins the same demo meeting.
        $host = $this->kit()->hostJoin($booking['sessionId'])['join'];
        $this->assertSame('MH26123099', $host['meetingId']);
        $this->assertSame('host', $host['role']);
        $this->assertSame('MH26123099', $this->http->last('demo/token')['meeting_id']);
        $this->assertSame('live', Store::value('SELECT status FROM sessions WHERE id = ?', [$booking['sessionId']]));
    }

    public function test_says_demo_meetings_are_unavailable_when_the_portal_refuses(): void
    {
        $this->http->on('api.meethour.io/*', FakeHttp::json(['success' => false, 'reason' => 'unavailable', 'message' => 'Demo meetings are not available right now.'], 503));
        $waiting = $this->kit()->overview()['waiting'][0];
        $this->kit()->admit($waiting['booking']['id']);
        $this->expectException(MeetHourError::class);
        $this->kit()->hostJoin($waiting['session']['id']);
    }

    public function test_answers_503_demo_unavailable_when_the_demo_endpoint_is_not_there(): void
    {
        $this->http->on('api.meethour.io/*', FakeHttp::json('<html>Not Found</html>', 404));
        $session = $this->kit()->overview()['upcoming'][0]['session'];
        $this->postJson("/api/kit/host/sessions/{$session['id']}/join", [], $this->signHost())
            ->assertStatus(503)->assertJson(['error' => 'demo_unavailable', 'message' => 'Demo meetings are not available right now.', 'code' => 'unavailable']);
    }

    public function test_answers_503_when_meet_hour_cannot_be_reached(): void
    {
        $this->http->on('api.meethour.io/*', fn () => throw new \MeetHour\StarterKit\Http\HttpUnreachable('refused'));
        $session = $this->kit()->overview()['upcoming'][0]['session'];
        $this->postJson("/api/kit/host/sessions/{$session['id']}/join", [], $this->signHost())->assertStatus(503)->assertJson(['error' => 'demo_unavailable', 'code' => 'unreachable']);
    }

    public function test_asks_for_a_new_demo_meeting_when_the_old_one_is_unknown(): void
    {
        $calls = 0;
        $this->http->on('api.meethour.io/*', function (array $r) use (&$calls) {
            $calls++;
            if (isset(json_decode((string) $r['body'], true)['meeting_id'])) {
                return FakeHttp::json(['success' => false, 'reason' => 'unknown_meeting', 'message' => 'Gone'], 404);
            }

            return ['success' => true, 'meeting_id' => 'MHNEW', 'passcode' => 'p', 'jwt' => 'j', 'domain' => '', 'api_key' => null, 'expires_at' => Time::iso(Time::nowMs() + 600_000)];
        });
        Store::insert('sessions', ['id' => 's_old', 'title' => 'T', 'kind' => 'slot', 'starts_at' => Time::now(), 'duration_min' => 30, 'capacity' => 1,
            'status' => 'scheduled', 'created_at' => Time::now(), 'meeting_id' => 'MHOLD', 'demo_expires_at' => Time::iso(Time::nowMs() + 300_000)]);
        $join = $this->kit()->hostJoin('s_old')['join'];
        $this->assertSame(2, $calls);
        $this->assertSame('MHNEW', $join['meetingId']);
        $this->assertSame('meethour.io', $join['domain']);
        $this->assertSame('', $join['apiKey']);
    }

    public function test_uses_the_domain_of_the_demo_answer(): void
    {
        $this->http->on('api.meethour.io/*', ['success' => true, 'meeting_id' => 'MHD', 'passcode' => '', 'jwt' => 'j', 'domain' => 'demo.meethour.io', 'expires_at' => Time::iso(Time::nowMs() + 600_000)]);
        Settings::set(['MEETHOUR_CONFERENCE_DOMAIN' => 'video.example.com']);
        $session = $this->kit()->overview()['upcoming'][0]['session'];
        $join = $this->kit()->hostJoin($session['id'])['join'];
        $this->assertSame('demo.meethour.io', $join['domain']);
        $this->assertSame('https://demo.meethour.io/MHD?mt=j', $join['joinUrl']); // no passcode: no pcode
    }

    public function test_seeds_a_class_timetable_for_group_use_cases_and_enforces_seats(): void
    {
        $this->useCase('classroom');
        $sessions = $this->kit()->sessions()['sessions'];
        $this->assertGreaterThanOrEqual(3, count($sessions));
        $s = $sessions[0];
        $this->assertSame(30, $s['capacity']);
        $this->assertSame(27, $s['seatsLeft']); // three sample bookings
        $r = $this->kit()->createBooking(['name' => 'Lena Fischer', 'email' => 'lena@example.com', 'sessionId' => $s['id']]);
        $this->assertSame($s['seatsLeft'] - 1, $r['session']['seatsLeft']);
        $stored = Store::value('SELECT token_hash FROM bookings WHERE id = ?', [$r['booking']['id']]);
        $this->assertNotSame($r['guestToken'], $stored);
        $this->assertSame(hash('sha256', $r['guestToken']), $stored); // only the hash is kept
        $this->assertGreaterThanOrEqual(43, strlen($r['guestToken']));

        Store::update('sessions', $s['id'], ['capacity' => 4]);
        $this->expectKitError(fn () => $this->kit()->createBooking(['name' => 'Mateo', 'email' => 'mateo@example.com', 'sessionId' => $s['id']]), 'full', 409);
        $this->expectKitError(fn () => $this->kit()->createBooking(['name' => 'Mateo', 'email' => 'mateo@example.com', 'sessionId' => 'nope']), 'not_found', 404);
    }

    public function test_full_message_comes_from_the_use_case_copy(): void
    {
        $this->useCase('webinar');
        $s = $this->kit()->sessions()['sessions'][0];
        Store::update('sessions', $s['id'], ['capacity' => 3]);
        $this->postJson('/api/kit/bookings', ['name' => 'Aiko', 'email' => 'aiko@example.com', 'sessionId' => $s['id']])
            ->assertStatus(409)->assertJson(['error' => 'full', 'message' => Kit::useCase()['copy']['book']['full']]);
    }

    public function test_validates_name_email_and_the_slot(): void
    {
        $this->expectKitError(fn () => $this->kit()->createBooking(['name' => '  ', 'email' => 'a@b.co']), 'invalid', 422);
        $this->expectKitError(fn () => $this->kit()->createBooking(['name' => 'Jo', 'email' => 'not-an-email']), 'invalid', 422);
        $this->expectKitError(fn () => $this->kit()->createBooking(['name' => 'Jo', 'email' => 'jo@example.com']), 'invalid_slot', 422);
        $this->expectKitError(fn () => $this->kit()->createBooking(['name' => 'Jo', 'email' => 'jo@example.com', 'startsAt' => 'tomorrow']), 'invalid_slot', 422);
        $this->expectKitError(fn () => $this->kit()->createBooking(['name' => 'Jo', 'email' => 'jo@example.com', 'startsAt' => $this->nextWeekday().'T09:07:00Z']), 'invalid_slot', 422);
        $long = str_repeat('é', 80);
        $r = $this->kit()->createBooking(['name' => $long, 'email' => ' JO@Example.com ', 'startsAt' => $this->firstFreeSlot(), 'notes' => str_repeat('n', 900)]);
        $this->assertSame(60, mb_strlen($r['booking']['name']));
        $this->assertSame('jo@example.com', $r['booking']['email']);
        $this->assertSame(500, strlen($r['booking']['notes']));
    }

    public function test_slots_are_weekdays_09_to_17_in_the_kit_time_zone_future_only_with_taken_ones_unavailable(): void
    {
        $monday = (new \DateTimeImmutable('next monday 06:00', new \DateTimeZone('UTC')));
        $this->travelTo($monday->getTimestamp() * 1000); // a Monday, 06:00 UTC
        Settings::set(['KIT_TIMEZONE' => 'America/New_York']);
        $day = $monday->format('Y-m-d');
        $r = $this->kit()->slots($day);
        $this->assertSame('America/New_York', $r['timezone']);
        $this->assertCount(16, $r['slots']); // 30-minute visits, 09:00-17:00
        $nineInNewYork = new \DateTimeImmutable($day.' 09:00', new \DateTimeZone('America/New_York'));
        $this->assertSame(Time::iso($nineInNewYork->getTimestamp() * 1000), $r['slots'][0]['startsAt']);
        $this->assertStringEndsWith('.000Z', $r['slots'][0]['startsAt']);
        $this->assertSame([], $this->kit()->slots($monday->modify('+5 days')->format('Y-m-d'))['slots']); // Saturday
        $this->kit()->createBooking(['name' => 'Jo', 'email' => 'jo@example.com', 'startsAt' => $r['slots'][2]['startsAt']]);
        $this->assertFalse($this->kit()->slots($day)['slots'][2]['available']);
        $this->getJson('/api/kit/slots?date=2026-02-31')->assertStatus(422)->assertJson(['error' => 'invalid_date']);
    }

    public function test_one_to_one_kits_without_admit_join_any_time_in_demo_and_on_time_in_live_mode(): void
    {
        $this->useCase('booking');
        $this->fakeDemo();
        $r = $this->kit()->createBooking(['name' => 'Priya Nair', 'email' => 'priya@example.com', 'startsAt' => $this->firstFreeSlot()]);
        $this->assertTrue($this->kit()->join($r['booking']['id'], $r['guestToken'])['join']['demo']); // tomorrow, but demo skips the time check

        $this->liveMode();
        $this->fakeLive();
        $r = $this->kit()->createBooking(['name' => 'Sam Okafor', 'email' => 'sam@example.com', 'startsAt' => $this->firstFreeSlot()]);
        try {
            $this->kit()->join($r['booking']['id'], $r['guestToken']);
            $this->fail('Expected too_early');
        } catch (\MeetHour\StarterKit\KitError $e) {
            $this->assertSame('too_early', $e->errorCode);
            $this->assertSame($r['session']['startsAt'], $e->extra['startsAt']);
        }
        $this->postJson("/api/kit/bookings/{$r['booking']['id']}/join", [], ['X-Booking-Token' => $r['guestToken']])
            ->assertStatus(409)->assertJson(['error' => 'too_early', 'startsAt' => $r['session']['startsAt']]);
        $this->travelTo(Time::ms($r['session']['startsAt']) - 5 * 60_000);
        $join = $this->kit()->join($r['booking']['id'], $r['guestToken'])['join'];
        $this->assertSame('live-jwt', $join['jwt']);
        $this->assertFalse($join['demo']);
        $this->assertSame('live-api-key', $join['apiKey']);
        $this->travelTo(Time::nowMs() + 2 * 3_600_000);
        $this->expectKitError(fn () => $this->kit()->join($r['booking']['id'], $r['guestToken']), 'ended', 409);
    }

    public function test_queue_kits_need_no_time_and_email_is_optional(): void
    {
        $this->useCase('support');
        $r = $this->kit()->createBooking(['name' => 'Lena', 'email' => '']);
        $this->assertSame('waiting', $r['booking']['status']);
        $this->assertSame('queue', $r['session']['kind']);
        $this->expectKitError(fn () => $this->kit()->createBooking(['name' => 'Lena', 'email' => 'bad']), 'invalid', 422);
    }

    public function test_cancelled_bookings_cannot_join_and_free_their_place(): void
    {
        $this->useCase('classroom');
        $s = $this->kit()->sessions()['sessions'][0];
        $r = $this->kit()->createBooking(['name' => 'Lena', 'email' => 'lena@example.com', 'sessionId' => $s['id']]);
        Store::update('bookings', $r['booking']['id'], ['status' => 'cancelled']);
        $this->expectKitError(fn () => $this->kit()->join($r['booking']['id'], $r['guestToken']), 'cancelled', 409);
        $this->assertSame($s['seatsLeft'], $this->kit()->sessions()['sessions'][0]['seatsLeft']);
    }

    public function test_demo_sample_data_for_one_to_one_kits(): void
    {
        $o = $this->kit()->overview();
        $this->assertCount(1, $o['waiting']);
        $this->assertSame('Jordan Reyes', $o['waiting'][0]['booking']['name']);
        $this->assertSame('jordan@example.com', $o['waiting'][0]['booking']['email']);
        $this->assertCount(2, $o['upcoming']);
        $this->assertSame('Telehealth', $o['upcoming'][0]['session']['title']);
        $this->assertSame(0, Time::ms($o['upcoming'][0]['session']['startsAt']) % 300_000); // rounded to 5 minutes
        $this->kit()->ensureSeeded();
        $this->assertSame(2, (int) Store::value('SELECT COUNT(*) FROM sessions')); // only once
    }

    public function test_live_mode_adds_no_sample_data(): void
    {
        $this->liveMode();
        $this->assertSame([], $this->kit()->overview()['upcoming']);
        $this->assertSame('live', $this->kit()->overview()['mode']);
    }

    public function test_the_store_is_a_sqlite_file_made_on_first_use(): void
    {
        $file = sys_get_temp_dir().'/kit-store-'.getmypid().'-'.bin2hex(random_bytes(3)).'/kit.sqlite';
        Store::reset();
        Store::$path = $file;
        try {
            $this->kit()->ensureSeeded();
            $this->assertFileExists($file);
            // A folder of its own, closed to web visitors when it sits under wp-content.
            $this->assertStringContainsString('Require all denied', (string) file_get_contents(dirname($file).'/.htaccess'));
            $this->assertFileExists(dirname($file).'/index.php');
            Store::reset(); // a new request: the data is still there
            $this->assertSame(2, (int) Store::value('SELECT COUNT(*) FROM sessions'));
        } finally {
            Store::reset();
            foreach ([...(glob(dirname($file).'/*') ?: []), dirname($file).'/.htaccess'] as $f) {
                @unlink($f);
            }
            @rmdir(dirname($file));
            Store::$path = ':memory:';
        }
    }
}
