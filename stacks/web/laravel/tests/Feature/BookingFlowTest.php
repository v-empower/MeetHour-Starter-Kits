<?php

namespace Tests\Feature;

use App\Exceptions\KitError;
use App\Exceptions\MeetHourError;
use App\Models\Booking;
use App\Models\KitSession;
use App\Support\Kit;
use App\Support\Time;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/** Booking, waiting room, admit and join (demo mode unless said otherwise). */
class BookingFlowTest extends TestCase
{
    private function expectKitError(callable $fn, string $code, ?int $status = null): void
    {
        try {
            $fn();
            $this->fail("Expected the kit error $code");
        } catch (KitError $e) {
            $this->assertSame($code, $e->errorCode);
            if ($status) {
                $this->assertSame($status, $e->status);
            }
        }
    }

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
        $this->assertSame('jwt-guest', $join['jwt']);
        $this->assertTrue($join['demo']);
        $this->assertSame('guest', $join['role']);
        $this->assertSame('Jordan Reyes', $join['displayName']);
        $this->assertSame('https://api.meethour.test/libs/v2.4.6/external_api.min.js', $join['scriptUrl']);
        $this->assertSame(Kit::useCase()['conference']['toolbar'], $join['conference']['toolbar']);
        $this->assertSame('joined', Booking::find($booking['id'])->status);

        $sent = $this->sent('demo/token');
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
        $this->assertSame('MH26123099', $this->sent('demo/token')['meeting_id']);
        $this->assertSame('live', KitSession::find($booking['sessionId'])->status);
    }

    public function test_says_demo_meetings_are_unavailable_when_the_portal_refuses(): void
    {
        Http::fake(['api.meethour.test/*' => Http::response(['success' => false, 'reason' => 'unavailable', 'message' => 'Demo meetings are not available right now.'], 503)]);
        $waiting = $this->kit()->overview()['waiting'][0];
        $this->kit()->admit($waiting['booking']['id']);
        $this->expectException(MeetHourError::class);
        $this->kit()->hostJoin($waiting['session']['id']);
    }

    public function test_answers_503_demo_unavailable_when_the_demo_endpoint_is_not_there(): void
    {
        Http::fake(['api.meethour.test/*' => Http::response('<html>Not Found</html>', 404)]);
        $session = $this->kit()->overview()['upcoming'][0]['session'];
        $this->postJson("/api/kit/host/sessions/{$session['id']}/join", [], $this->signHost())
            ->assertStatus(503)->assertJson(['error' => 'demo_unavailable', 'code' => 'unavailable']);
    }

    public function test_asks_for_a_new_demo_meeting_when_the_old_one_is_unknown(): void
    {
        $calls = 0;
        Http::fake(['api.meethour.test/*' => function ($r) use (&$calls) {
            $calls++;
            if (isset($r->data()['meeting_id'])) {
                return Http::response(['success' => false, 'reason' => 'unknown_meeting', 'message' => 'Gone'], 404);
            }

            return Http::response(['success' => true, 'meeting_id' => 'MHNEW', 'passcode' => 'p', 'jwt' => 'j', 'domain' => '', 'api_key' => null, 'expires_at' => now()->addMinutes(10)->toIso8601ZuluString()]);
        }]);
        $session = KitSession::query()->create(['id' => 's_old', 'title' => 'T', 'kind' => 'slot', 'starts_at' => now()->toIso8601ZuluString(), 'duration_min' => 30, 'capacity' => 1,
            'status' => 'scheduled', 'created_at' => now()->toIso8601ZuluString(), 'meeting_id' => 'MHOLD', 'demo_expires_at' => now()->addMinutes(5)->toIso8601ZuluString()]);
        $join = $this->kit()->hostJoin($session->id)['join'];
        $this->assertSame(2, $calls);
        $this->assertSame('MHNEW', $join['meetingId']);
        $this->assertSame('meethour.io', $join['domain']);
        $this->assertSame('', $join['apiKey']);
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
        $this->assertNotSame($r['guestToken'], Booking::find($r['booking']['id'])->token_hash);
        $this->assertSame(hash('sha256', $r['guestToken']), Booking::find($r['booking']['id'])->token_hash);
        $this->assertGreaterThanOrEqual(43, strlen($r['guestToken']));

        KitSession::find($s['id'])->update(['capacity' => 4]);
        $this->expectKitError(fn () => $this->kit()->createBooking(['name' => 'Mateo', 'email' => 'mateo@example.com', 'sessionId' => $s['id']]), 'full', 409);
        $this->expectKitError(fn () => $this->kit()->createBooking(['name' => 'Mateo', 'email' => 'mateo@example.com', 'sessionId' => 'nope']), 'not_found', 404);
    }

    public function test_full_message_comes_from_the_use_case_copy(): void
    {
        $this->useCase('webinar');
        $s = $this->kit()->sessions()['sessions'][0];
        KitSession::find($s['id'])->update(['capacity' => 3]);
        $this->postJson('/api/kit/bookings', ['name' => 'Aiko', 'email' => 'aiko@example.com', 'sessionId' => $s['id']])
            ->assertStatus(409)->assertJson(['error' => 'full', 'message' => 'Registration is full']);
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
        $this->travelTo(now('UTC')->next(CarbonInterface::MONDAY)->setTime(6, 0)); // a Monday, 06:00 UTC
        config(['kit.timezone' => 'America/New_York']);
        $monday = now('UTC')->format('Y-m-d');
        $r = $this->kit()->slots($monday);
        $this->assertSame('America/New_York', $r['timezone']);
        $this->assertCount(16, $r['slots']); // 30-minute visits, 09:00-17:00
        $this->assertSame(now('America/New_York')->setTime(9, 0)->utc()->format('Y-m-d\TH:i:s.v\Z'), $r['slots'][0]['startsAt']);
        $this->assertStringEndsWith('.000Z', $r['slots'][0]['startsAt']);
        $this->assertSame([], $this->kit()->slots(now('UTC')->addDays(5)->format('Y-m-d'))['slots']); // Saturday
        $this->kit()->createBooking(['name' => 'Jo', 'email' => 'jo@example.com', 'startsAt' => $r['slots'][2]['startsAt']]);
        $this->assertFalse($this->kit()->slots($monday)['slots'][2]['available']);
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
        } catch (KitError $e) {
            $this->assertSame('too_early', $e->errorCode);
            $this->assertSame($r['session']['startsAt'], $e->extra['startsAt']);
        }
        $this->travelTo(Carbon::createFromTimestampMs(Time::ms($r['session']['startsAt']))->subMinutes(5));
        $join = $this->kit()->join($r['booking']['id'], $r['guestToken'])['join'];
        $this->assertSame('live-jwt', $join['jwt']);
        $this->assertFalse($join['demo']);
        $this->assertSame('live-api-key', $join['apiKey']);
        $this->travelTo(now()->addHours(2));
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
        Booking::find($r['booking']['id'])->update(['status' => 'cancelled']);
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
        $this->assertSame(2, KitSession::count()); // only once
    }

    public function test_live_mode_adds_no_sample_data(): void
    {
        $this->liveMode();
        $this->assertSame([], $this->kit()->overview()['upcoming']);
        $this->assertSame('live', $this->kit()->overview()['mode']);
    }
}
