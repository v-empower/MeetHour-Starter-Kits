<?php

declare(strict_types=1);

namespace Drupal\Tests\meethour_kit\Kernel;

use Drupal\meethour_kit\Kit\MeetHour;
use Drupal\meethour_kit\Kit\Time;
use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\Attributes\RunTestsInSeparateProcesses;

/**
 * Tests live mode: the Meet Hour API calls, with the HTTP client faked.
 *
 * Live mode: the Meet Hour API v1.2 calls and their payloads (contract/kit-api.md › Meet Hour calls), HTTP faked.
 */
#[Group('meethour_kit')]
#[RunTestsInSeparateProcesses]
final class LiveModeTest extends KitKernelTestBase {

  /**
   * {@inheritdoc}
   */
  protected function setUp(): void {
    parent::setUp();
    $this->liveMode();
  }

  /**
   * Schedules the meeting with the use case options and sends UI config to generate JWT.
   */
  public function testSchedulesTheMeetingWithTheUseCaseOptionsAndSendsUiConfigToGenerateJwt(): void {
    $this->fakeLive();
    ['booking' => $booking, 'session' => $session] = $this->kit()->createBooking(['name' => 'Jordan Reyes', 'email' => 'jordan@example.com', 'startsAt' => $this->firstFreeSlot()]);
    // Scheduled on Meet Hour at once.
    $this->assertTrue($session['hasMeeting']);
    $schedule = $this->http->last('schedulemeeting');
    $this->assertSame($this->kitConfig()->useCase()['conference']['meeting_options'], $schedule['options']);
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
    // No attendees, no contacts.
    $this->assertArrayNotHasKey('attend', $schedule);
    $this->assertArrayNotHasKey('ghost_owner', $schedule);

    $host = $this->kit()->hostJoin($booking['sessionId'])['join'];
    $this->assertSame('live-jwt', $host['jwt']);
    $this->assertSame('MHR1', $host['meetingId']);
    $this->assertSame('pw', $host['passcode']);
    $this->assertSame('live-api-key', $host['apiKey']);
    $this->assertSame('https://meethour.io/MHR1?pcode=pw&mt=live-jwt', $host['joinUrl']);
    $jwt = $this->http->last('getjwt');
    $this->assertSame('MHR1', $jwt['meeting_id']);
    $this->assertSame(1, $jwt['is_host']);
    $this->assertSame('host', $jwt['app_user_id']);
    $this->assertSame('moderator', $jwt['role']);
    $this->assertSame('Clinician', $jwt['app_user_name']);
    $this->assertArrayNotHasKey('contact_id', $jwt);
    $this->assertSame($this->kitConfig()->useCase()['conference']['toolbar'], $jwt['ui_config']['TOOLBAR_BUTTONS']);
    $this->assertSame('true', $jwt['ui_config']['applyMeetingSettings']);
    // The account's Config Settings apply.
    $this->assertArrayNotHasKey('config', $jwt);

    $request = $this->http->lastRequest('getjwt');
    $this->assertSame('Bearer at', $request['headers']['Authorization']);
    $this->assertSame('application/json', $request['headers']['Content-Type']);
    $this->assertSame('https://api.meethour.io/api/v1.2/getjwt', $request['url']);
  }

  /**
   * Sends config to generate JWT when the host picks the kits config settings.
   */
  public function testSendsConfigToGenerateJwtWhenTheHostPicksTheKitsConfigSettings(): void {
    $this->fakeLive();
    $this->conference()->saveHostChoice(['configSource' => 'kit', 'config' => ['customResolution' => '1080']]);
    $r = $this->kit()->createBooking(['name' => 'Jordan Reyes', 'email' => 'jordan@example.com', 'startsAt' => $this->firstFreeSlot()]);
    $this->kit()->admit($r['booking']['id']);
    $this->kit()->join($r['booking']['id'], $r['guestToken']);
    $jwt = $this->http->last('getjwt');
    $this->assertSame('1080', $jwt['config']['customResolution']);
    $this->assertSame(0, $jwt['is_host']);
    $this->assertSame('guest-' . $r['booking']['id'], $jwt['app_user_id']);
    $this->assertSame('Jordan Reyes', $jwt['app_user_name']);
    $this->assertSame('jordan@example.com', $jwt['app_user_email']);
    $this->assertSame('participant', $jwt['role']);
  }

  /**
   * People join as app users with no contact and guests cannot ask for moderator.
   */
  public function testPeopleJoinAsAppUsersWithNoContactAndGuestsCannotAskForModerator(): void {
    $this->fakeLive();
    $r = $this->kit()->createBooking(['name' => 'Priya Nair', 'email' => 'priya@example.com', 'startsAt' => $this->firstFreeSlot()]);
    $this->kit()->admit($r['booking']['id']);
    // A guest asking the API for the host role or another id gets neither: both come from the booking.
    $this->postJson('/api/kit/bookings/' . $r['booking']['id'] . '/join', ['role' => 'host', 'userId' => 'host', 'is_host' => 1], ['X-Booking-Token' => $r['guestToken']])->assertOk();
    $jwt = $this->http->last('getjwt');
    $this->assertSame(0, $jwt['is_host']);
    $this->assertSame('participant', $jwt['role']);
    $this->assertSame('guest-' . $r['booking']['id'], $jwt['app_user_id']);
    $this->assertSame(0, $this->http->count('addcontact'));
    $this->assertSame(0, $this->http->count('contacts/add'));
  }

  /**
   * Keeps the access token until it expires.
   */
  public function testKeepsTheAccessTokenUntilItExpires(): void {
    $this->fakeLive();
    $mh = $this->service(MeetHour::class);
    $this->assertSame('at', $mh->accessToken());
    $mh->accessToken();
    $this->assertSame(1, $this->http->count('oauth/token'));
    $this->assertSame(['grant_type' => 'password', 'client_id' => 'id', 'client_secret' => 's', 'username' => 'u', 'password' => 'p', 'scope' => ''], $this->http->last('oauth/token'));
    // Past expires_in minus a minute: a new token.
    $this->travelTo(Time::nowMs() + 3600 * 1000);
    $mh->accessToken();
    $this->assertSame(2, $this->http->count('oauth/token'));
  }

  /**
   * Schedule parts in the kit time zone.
   */
  public function testSchedulePartsInTheKitTimeZone(): void {
    $ms = strtotime('2026-12-30 23:30:00 UTC') * 1000;
    $this->assertSame(['meeting_date' => '30-12-2026', 'meeting_time' => '11:30', 'meeting_meridiem' => 'PM'], MeetHour::scheduleParts($ms, 'UTC'));
    $this->assertSame(['meeting_date' => '31-12-2026', 'meeting_time' => '12:30', 'meeting_meridiem' => 'AM'], MeetHour::scheduleParts($ms, 'Europe/Berlin'));
    $this->assertSame(['meeting_date' => '31-12-2026', 'meeting_time' => '05:00', 'meeting_meridiem' => 'AM'], MeetHour::scheduleParts($ms, 'Asia/Kolkata'));
  }

  /**
   * Webinars schedule register and join with webinar tokens.
   */
  public function testWebinarsScheduleRegisterAndJoinWithWebinarTokens(): void {
    $this->useCase('webinar');
    $this->fakeLive();
    $this->http->on('api.meethour.io/api/v1.2/webinar/schedule', ['success' => TRUE, 'room' => 'WEB1']);
    $this->http->on('api.meethour.io/api/v1.2/webinar/registrants/create', ['success' => TRUE]);
    $this->http->on('api.meethour.io/api/v1.2/webinar/token', ['success' => TRUE, 'jwt' => 'webinar-jwt']);
    $startMs = $this->startOfHourInDays(1);
    $session = $this->postJson('/api/kit/host/sessions', ['title' => 'Launch day', 'startsAt' => Time::iso($startMs), 'durationMin' => 90, 'capacity' => 200], $this->signHost())
      ->assertStatus(201)->assertPath('session.hasMeeting', TRUE)->json('session');
    $schedule = $this->http->last('webinar/schedule');
    $this->assertSame('Launch day', $schedule['title']);
    $this->assertSame(gmdate('Y-m-d H:i', intdiv($startMs, 1000)), $schedule['startAt']);
    $this->assertSame(gmdate('Y-m-d H:i', intdiv($startMs, 1000) + 90 * 60), $schedule['endAt']);
    $this->assertSame('UTC', $schedule['timezone']);

    $r = $this->kit()->createBooking(['name' => 'Priya Nair Rao', 'email' => 'priya@example.com', 'sessionId' => $session['id']]);
    $this->assertSame(['meeting_id' => 'WEB1', 'first_name' => 'Priya', 'last_name' => 'Nair Rao', 'email' => 'priya@example.com'], $this->http->last('registrants/create'));

    $this->kit()->hostJoin($session['id']);
    $this->assertSame(['room' => 'WEB1', 'role' => 'moderator', 'name' => $this->kitConfig()->useCase()['hostLabel'], 'user_id' => 'host'], $this->http->last('webinar/token'));
    $this->travelTo($startMs);
    $join = $this->kit()->join($r['booking']['id'], $r['guestToken'])['join'];
    $this->assertSame('webinar-jwt', $join['jwt']);
    $this->assertSame(['room' => 'WEB1', 'role' => 'visitor', 'name' => 'Priya Nair Rao', 'email' => 'priya@example.com', 'user_id' => 'guest-' . $r['booking']['id']], $this->http->last('webinar/token'));
  }

  /**
   * A failed webinar registration keeps the booking.
   */
  public function testFailedWebinarRegistrationKeepsTheBooking(): void {
    $this->useCase('webinar');
    $this->fakeLive();
    $this->http->on('api.meethour.io/api/v1.2/webinar/schedule', ['success' => TRUE, 'room' => 'WEB1']);
    $this->http->on('api.meethour.io/api/v1.2/webinar/registrants/create', FakeHttp::json(['success' => FALSE, 'message' => 'Registration closed'], 422));
    $session = $this->postJson('/api/kit/host/sessions', ['title' => 'Launch', 'startsAt' => Time::iso($this->startOfHourInDays(1))], $this->signHost())->json('session');
    $this->postJson('/api/kit/bookings', ['name' => 'Priya', 'email' => 'priya@example.com', 'sessionId' => $session['id']])->assertStatus(201);
  }

  /**
   * Contacts and recordings come from Meet Hour.
   */
  public function testContactsAndRecordingsComeFromMeetHour(): void {
    $this->fakeLive();
    $this->http->on('api.meethour.io/api/v1.2/customer/contacts', ['success' => TRUE, 'contacts' => [
      ['id' => 7, 'first_name' => 'Ada', 'last_name' => 'Lovelace', 'email' => 'ada@example.com'], ['id' => 8, 'first_name' => 'Solo', 'last_name' => NULL, 'email' => 's@example.com'],
    ]]);
    $this->http->on('api.meethour.io/api/v1.2/customer/videorecordinglist', ['success' => TRUE,
      'meethour_recordings' => [['recording_name' => 'Class 1', 'recording_date' => '2026-12-29', 'duration' => '00:45:00', 'meeting_id' => 'MHR1']],
      'dropbox_recordings' => [['name' => 'Backup']], 'total' => 2]);
    $this->getJson('/api/kit/host/contacts', $this->signHost())->assertOk()->assertExactJson(['contacts' => [
      ['id' => '7', 'name' => 'Ada Lovelace', 'email' => 'ada@example.com'], ['id' => '8', 'name' => 'Solo', 'email' => 's@example.com'],
    ]]);
    $this->assertSame(['limit' => 50, 'page' => 1], $this->http->last('customer/contacts'));
    $this->getJson('/api/kit/host/recordings', $this->signHost())->assertOk()->assertExactJson(['recordings' => [
      ['name' => 'Class 1', 'date' => '2026-12-29', 'duration' => '00:45:00', 'meetingId' => 'MHR1'], ['name' => 'Backup', 'date' => '', 'duration' => '', 'meetingId' => ''],
    ]]);
    $this->assertSame(['limit' => 20, 'page' => 1], $this->http->last('videorecordinglist'));
  }

  /**
   * Meet Hour errors answer 502 meethour.
   */
  public function testMeetHourErrorsAnswer502Meethour(): void {
    $this->fakeLive();
    $this->http->on('api.meethour.io/api/v1.2/meeting/schedulemeeting', ['success' => FALSE, 'message' => 'Your plan does not allow this.', 'code' => 403]);
    $this->postJson('/api/kit/bookings', ['name' => 'Jordan', 'email' => 'jordan@example.com', 'startsAt' => $this->firstFreeSlot()])
      ->assertStatus(502)->assertJson(['error' => 'meethour', 'message' => 'Your plan does not allow this.', 'code' => 403]);
    $this->http->on('api.meethour.io/api/v1.2/meeting/schedulemeeting', FakeHttp::json('<html>Bad gateway</html>', 502));
    $this->postJson('/api/kit/bookings', ['name' => 'Jordan', 'email' => 'jordan@example.com', 'startsAt' => $this->firstFreeSlot()])
      ->assertStatus(502)->assertJson(['error' => 'meethour', 'message' => 'Meet Hour answered HTTP 502 without JSON']);
  }

  /**
   * The mode follows the four account values.
   */
  public function testTheModeFollowsTheFourAccountValues(): void {
    $this->assertSame('live', $this->kitConfig()->mode());
    $this->env(['MEETHOUR_PASSWORD' => '']);
    $this->assertSame('demo', $this->kitConfig()->mode());
    $this->assertSame('demo-secret', $this->kitConfig()->webhookSecret());
  }

}
