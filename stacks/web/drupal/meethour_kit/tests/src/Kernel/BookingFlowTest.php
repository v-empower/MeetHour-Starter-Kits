<?php

declare(strict_types=1);

namespace Drupal\Tests\meethour_kit\Kernel;

use Drupal\meethour_kit\Kit\KitError;
use Drupal\meethour_kit\Kit\MeetHourError;
use Drupal\meethour_kit\Kit\Store;
use Drupal\meethour_kit\Kit\Time;
use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\Attributes\RunTestsInSeparateProcesses;

/**
 * Tests the booking flows: slots, classes, the queue, the waiting room and joining.
 *
 * Booking, waiting room, admit and join (demo mode unless said otherwise).
 */
#[Group('meethour_kit')]
#[RunTestsInSeparateProcesses]
final class BookingFlowTest extends KitKernelTestBase {

  /**
   * Books a free slot waits is admitted and joins a demo meeting with the kit settings.
   */
  public function testBooksFreeSlotWaitsIsAdmittedAndJoinsDemoMeetingWithTheKitSettings(): void {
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
    $this->assertSame($this->kitConfig()->useCase()['conference']['toolbar'], $join['conference']['toolbar']);
    $this->assertSame('joined', $this->store()->value('SELECT status FROM {meethour_kit_bookings} WHERE id = :id', [':id' => $booking['id']]));

    $sent = $this->http->last('demo/token');
    $this->assertSame('guest', $sent['role']);
    $this->assertSame($this->kitConfig()->useCase()['conference']['toolbar'], $sent['ui_config']['TOOLBAR_BUTTONS']);
    $this->assertSame('true', $sent['ui_config']['applyMeetingSettings']);
    $this->assertTrue($sent['config']['prejoinPageEnabled']);
    $this->assertContains('ALLOW_GUEST', $sent['options']);
    // A new demo meeting.
    $this->assertArrayNotHasKey('meeting_id', $sent);
    $this->assertFalse($sent['lobby']);

    // The host joins the same demo meeting.
    $host = $this->kit()->hostJoin($booking['sessionId'])['join'];
    $this->assertSame('MH26123099', $host['meetingId']);
    $this->assertSame('host', $host['role']);
    $this->assertSame('MH26123099', $this->http->last('demo/token')['meeting_id']);
    $this->assertSame('live', $this->store()->value('SELECT status FROM {meethour_kit_sessions} WHERE id = :id', [':id' => $booking['sessionId']]));
  }

  /**
   * Says demo meetings are unavailable when the portal refuses.
   */
  public function testSaysDemoMeetingsAreUnavailableWhenThePortalRefuses(): void {
    $this->http->on('api.meethour.io/*', FakeHttp::json(['success' => FALSE, 'reason' => 'unavailable', 'message' => 'Demo meetings are not available right now.'], 503));
    $waiting = $this->kit()->overview()['waiting'][0];
    $this->kit()->admit($waiting['booking']['id']);
    $this->expectException(MeetHourError::class);
    $this->kit()->hostJoin($waiting['session']['id']);
  }

  /**
   * Answers 503 demo unavailable when the demo endpoint is not there.
   */
  public function testAnswers503DemoUnavailableWhenTheDemoEndpointIsNotThere(): void {
    $this->http->on('api.meethour.io/*', FakeHttp::json('<html>Not Found</html>', 404));
    $session = $this->kit()->overview()['upcoming'][0]['session'];
    $this->postJson("/api/kit/host/sessions/{$session['id']}/join", [], $this->signHost())
      ->assertStatus(503)->assertJson(['error' => 'demo_unavailable', 'message' => 'Demo meetings are not available right now.', 'code' => 'unavailable']);
  }

  /**
   * Answers 503 when Meet Hour cannot be reached.
   */
  public function testAnswers503WhenMeetHourCannotBeReached(): void {
    $this->http->on('api.meethour.io/*', FakeHttp::unreachable());
    $session = $this->kit()->overview()['upcoming'][0]['session'];
    $this->postJson("/api/kit/host/sessions/{$session['id']}/join", [], $this->signHost())->assertStatus(503)->assertJson(['error' => 'demo_unavailable', 'code' => 'unreachable']);
  }

  /**
   * Asks for a new demo meeting when the old one is unknown.
   */
  public function testAsksForNewDemoMeetingWhenTheOldOneIsUnknown(): void {
    $calls = 0;
    $this->http->on('api.meethour.io/*', function (array $r) use (&$calls) {
        $calls++;
      if (isset(json_decode((string) $r['body'], TRUE)['meeting_id'])) {
              return FakeHttp::json(['success' => FALSE, 'reason' => 'unknown_meeting', 'message' => 'Gone'], 404);
      }

        return ['success' => TRUE, 'meeting_id' => 'MHNEW', 'passcode' => 'p', 'jwt' => 'j', 'domain' => '', 'api_key' => NULL, 'expires_at' => Time::iso(Time::nowMs() + 600_000)];
    });
    $this->store()->insert('meethour_kit_sessions', ['id' => 's_old', 'title' => 'T', 'kind' => 'slot', 'starts_at' => Time::now(), 'duration_min' => 30, 'capacity' => 1,
      'status' => 'scheduled', 'created_at' => Time::now(), 'meeting_id' => 'MHOLD', 'demo_expires_at' => Time::iso(Time::nowMs() + 300_000)]);
    $join = $this->kit()->hostJoin('s_old')['join'];
    $this->assertSame(2, $calls);
    $this->assertSame('MHNEW', $join['meetingId']);
    $this->assertSame('meethour.io', $join['domain']);
    $this->assertSame('', $join['apiKey']);
  }

  /**
   * Uses the domain of the demo answer.
   */
  public function testUsesTheDomainOfTheDemoAnswer(): void {
    $this->http->on('api.meethour.io/*', ['success' => TRUE, 'meeting_id' => 'MHD', 'passcode' => '', 'jwt' => 'j', 'domain' => 'demo.meethour.io', 'expires_at' => Time::iso(Time::nowMs() + 600_000)]);
    $this->env(['MEETHOUR_CONFERENCE_DOMAIN' => 'video.example.com']);
    $session = $this->kit()->overview()['upcoming'][0]['session'];
    $join = $this->kit()->hostJoin($session['id'])['join'];
    $this->assertSame('demo.meethour.io', $join['domain']);
    // No passcode: no pcode.
    $this->assertSame('https://demo.meethour.io/MHD?mt=j', $join['joinUrl']);
  }

  /**
   * Seeds a class timetable for group use cases and enforces seats.
   */
  public function testSeedsClassTimetableForGroupUseCasesAndEnforcesSeats(): void {
    $this->useCase('classroom');
    $sessions = $this->kit()->sessions()['sessions'];
    $this->assertGreaterThanOrEqual(3, count($sessions));
    $s = $sessions[0];
    $this->assertSame(30, $s['capacity']);
    // Three sample bookings.
    $this->assertSame(27, $s['seatsLeft']);
    $r = $this->kit()->createBooking(['name' => 'Lena Fischer', 'email' => 'lena@example.com', 'sessionId' => $s['id']]);
    $this->assertSame($s['seatsLeft'] - 1, $r['session']['seatsLeft']);
    $stored = $this->store()->value('SELECT token_hash FROM {meethour_kit_bookings} WHERE id = :id', [':id' => $r['booking']['id']]);
    $this->assertNotSame($r['guestToken'], $stored);
    // Only the hash is kept.
    $this->assertSame(hash('sha256', $r['guestToken']), $stored);
    $this->assertGreaterThanOrEqual(43, strlen($r['guestToken']));

    $this->store()->update('meethour_kit_sessions', ['capacity' => 4], ['id' => $s['id']]);
    $this->expectKitError(fn () => $this->kit()->createBooking(['name' => 'Mateo', 'email' => 'mateo@example.com', 'sessionId' => $s['id']]), 'full', 409);
    $this->expectKitError(fn () => $this->kit()->createBooking(['name' => 'Mateo', 'email' => 'mateo@example.com', 'sessionId' => 'nope']), 'not_found', 404);
  }

  /**
   * Full message comes from the use case copy.
   */
  public function testFullMessageComesFromTheUseCaseCopy(): void {
    $this->useCase('webinar');
    $s = $this->kit()->sessions()['sessions'][0];
    $this->store()->update('meethour_kit_sessions', ['capacity' => 3], ['id' => $s['id']]);
    $this->postJson('/api/kit/bookings', ['name' => 'Aiko', 'email' => 'aiko@example.com', 'sessionId' => $s['id']])
      ->assertStatus(409)->assertJson(['error' => 'full', 'message' => $this->kitConfig()->useCase()['copy']['book']['full']]);
  }

  /**
   * Validates name email and the slot.
   */
  public function testValidatesNameEmailAndTheSlot(): void {
    $this->expectKitError(fn () => $this->kit()->createBooking(['name' => '  ', 'email' => 'a@b.co']), 'invalid', 422);
    $this->expectKitError(fn () => $this->kit()->createBooking(['name' => 'Jo', 'email' => 'not-an-email']), 'invalid', 422);
    $this->expectKitError(fn () => $this->kit()->createBooking(['name' => 'Jo', 'email' => 'jo@example.com']), 'invalid_slot', 422);
    $this->expectKitError(fn () => $this->kit()->createBooking(['name' => 'Jo', 'email' => 'jo@example.com', 'startsAt' => 'tomorrow']), 'invalid_slot', 422);
    $this->expectKitError(fn () => $this->kit()->createBooking(['name' => 'Jo', 'email' => 'jo@example.com', 'startsAt' => $this->nextWeekday() . 'T09:07:00Z']), 'invalid_slot', 422);
    $long = str_repeat('é', 80);
    $r = $this->kit()->createBooking(['name' => $long, 'email' => ' JO@Example.com ', 'startsAt' => $this->firstFreeSlot(), 'notes' => str_repeat('n', 900)]);
    $this->assertSame(60, mb_strlen($r['booking']['name']));
    $this->assertSame('jo@example.com', $r['booking']['email']);
    $this->assertSame(500, strlen($r['booking']['notes']));
  }

  /**
   * Slots are weekdays 09 to 17 in the kit time zone future only with taken ones unavailable.
   */
  public function testSlotsAreWeekdays09To17InTheKitTimeZoneFutureOnlyWithTakenOnesUnavailable(): void {
    $monday = (new \DateTimeImmutable('next monday 06:00', new \DateTimeZone('UTC')));
    // A Monday, 06:00 UTC.
    $this->travelTo($monday->getTimestamp() * 1000);
    $this->env(['KIT_TIMEZONE' => 'America/New_York']);
    $day = $monday->format('Y-m-d');
    $r = $this->kit()->slots($day);
    $this->assertSame('America/New_York', $r['timezone']);
    // 30-minute visits, 09:00-17:00
    $this->assertCount(16, $r['slots']);
    $nineInNewYork = new \DateTimeImmutable($day . ' 09:00', new \DateTimeZone('America/New_York'));
    $this->assertSame(Time::iso($nineInNewYork->getTimestamp() * 1000), $r['slots'][0]['startsAt']);
    $this->assertStringEndsWith('.000Z', $r['slots'][0]['startsAt']);
    // Saturday.
    $this->assertSame([], $this->kit()->slots($monday->modify('+5 days')->format('Y-m-d'))['slots']);
    $this->kit()->createBooking(['name' => 'Jo', 'email' => 'jo@example.com', 'startsAt' => $r['slots'][2]['startsAt']]);
    $this->assertFalse($this->kit()->slots($day)['slots'][2]['available']);
    $this->getJson('/api/kit/slots?date=2026-02-31')->assertStatus(422)->assertJson(['error' => 'invalid_date']);
  }

  /**
   * One to one kits without admit join any time in demo and on time in live mode.
   */
  public function testOneToOneKitsWithoutAdmitJoinAnyTimeInDemoAndOnTimeInLiveMode(): void {
    $this->useCase('booking');
    $this->fakeDemo();
    $r = $this->kit()->createBooking(['name' => 'Priya Nair', 'email' => 'priya@example.com', 'startsAt' => $this->firstFreeSlot()]);
    // tomorrow, but demo skips the time check.
    $this->assertTrue($this->kit()->join($r['booking']['id'], $r['guestToken'])['join']['demo']);

    $this->liveMode();
    $this->fakeLive();
    $r = $this->kit()->createBooking(['name' => 'Sam Okafor', 'email' => 'sam@example.com', 'startsAt' => $this->firstFreeSlot()]);
    try {
      $this->kit()->join($r['booking']['id'], $r['guestToken']);
      $this->fail('Expected too_early');
    }
    catch (KitError $e) {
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

  /**
   * Queue kits need no time and email is optional.
   */
  public function testQueueKitsNeedNoTimeAndEmailIsOptional(): void {
    $this->useCase('support');
    $r = $this->kit()->createBooking(['name' => 'Lena', 'email' => '']);
    $this->assertSame('waiting', $r['booking']['status']);
    $this->assertSame('queue', $r['session']['kind']);
    $this->expectKitError(fn () => $this->kit()->createBooking(['name' => 'Lena', 'email' => 'bad']), 'invalid', 422);
  }

  /**
   * Cancelled bookings cannot join and free their place.
   */
  public function testCancelledBookingsCannotJoinAndFreeTheirPlace(): void {
    $this->useCase('classroom');
    $s = $this->kit()->sessions()['sessions'][0];
    $r = $this->kit()->createBooking(['name' => 'Lena', 'email' => 'lena@example.com', 'sessionId' => $s['id']]);
    $this->store()->update('meethour_kit_bookings', ['status' => 'cancelled'], ['id' => $r['booking']['id']]);
    $this->expectKitError(fn () => $this->kit()->join($r['booking']['id'], $r['guestToken']), 'cancelled', 409);
    $this->assertSame($s['seatsLeft'], $this->kit()->sessions()['sessions'][0]['seatsLeft']);
  }

  /**
   * Demo sample data for one to one kits.
   */
  public function testDemoSampleDataForOneToOneKits(): void {
    $o = $this->kit()->overview();
    $this->assertCount(1, $o['waiting']);
    $this->assertSame('Jordan Reyes', $o['waiting'][0]['booking']['name']);
    $this->assertSame('jordan@example.com', $o['waiting'][0]['booking']['email']);
    $this->assertCount(2, $o['upcoming']);
    $this->assertSame('Telehealth', $o['upcoming'][0]['session']['title']);
    // Rounded to 5 minutes.
    $this->assertSame(0, Time::ms($o['upcoming'][0]['session']['startsAt']) % 300_000);
    $this->kit()->ensureSeeded();
    // Only once.
    $this->assertSame(2, (int) $this->store()->value('SELECT COUNT(*) FROM {meethour_kit_sessions}'));
  }

  /**
   * Live mode adds no sample data.
   */
  public function testLiveModeAddsNoSampleData(): void {
    $this->liveMode();
    $this->assertSame([], $this->kit()->overview()['upcoming']);
    $this->assertSame('live', $this->kit()->overview()['mode']);
  }

  /**
   * The store is the Drupal site's own database.
   */
  public function testTheStoreIsTheDrupalDatabase(): void {
    // Demo sample data on first use.
    $this->getJson('/api/kit/host/overview', $this->signHost())->assertOk();
    $db = $this->container->get('database');
    $this->assertTrue($db->schema()->tableExists('meethour_kit_sessions'));
    $this->assertSame(2, (int) $db->query('SELECT COUNT(*) FROM {meethour_kit_sessions}')->fetchField());
    // A new request: the data is still there.
    $fresh = new Store($db);
    $this->assertNotNull($fresh->setting('seeded'));
  }

}
