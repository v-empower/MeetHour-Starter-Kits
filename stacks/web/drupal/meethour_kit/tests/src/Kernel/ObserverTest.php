<?php

declare(strict_types=1);

namespace Drupal\Tests\meethour_kit\Kernel;

use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\Attributes\RunTestsInSeparateProcesses;

/**
 * Tests the silent observer (quality review).
 *
 * Silent observer (contract 1.1 › Silent observer): quality review watches a call with the read-only ghost toolbar.
 */
#[Group('meethour_kit')]
#[RunTestsInSeparateProcesses]
final class ObserverTest extends KitKernelTestBase {
  private const GHOST = ['closedcaptions', 'filmstrip', 'fullscreen', 'hangup', 'horizontalstrip', 'stage', 'stageview', 'tileview', 'videoquality'];

  /**
   * {@inheritdoc}
   */
  protected function setUp(): void {
    parent::setUp();
    $this->useCase('quality-review');
  }

  /**
   * Demo the observer joins as a visible guest with the ghost toolbar.
   */
  public function testDemoTheObserverJoinsAsVisibleGuestWithTheGhostToolbar(): void {
    $this->fakeDemo();
    $session = $this->getJson('/api/kit/host/overview', $this->signHost())->json('upcoming.0.session.id');
    $join = $this->postJson("/api/kit/host/sessions/$session/observe", [], $this->signHost())->assertOk()->json('join');
    $this->assertSame('observer', $join['role']);
    $this->assertTrue($join['observerVisible']);
    $this->assertTrue($join['demo']);
    $this->assertSame('Supervisor (observer)', $join['displayName']);
    $this->assertSame(self::GHOST, $join['conference']['toolbar']);
    $this->assertFalse($join['conference']['featureFlags']['invite.enabled']);
    $this->assertFalse($join['conference']['featureFlags']['recording.enabled']);
    $this->assertFalse($join['conference']['featureFlags']['live-streaming.enabled']);
    $this->assertArrayNotHasKey('chat.enabled', $join['conference']['featureFlags']);
    $this->assertTrue($join['conference']['config']['startWithAudioMuted']);
    $this->assertTrue($join['conference']['config']['startWithVideoMuted']);
    // demo: a visible guest.
    $this->assertFalse(self::claims($join['jwt'])['context']['user']['moderator']);

    $sent = $this->http->last('demo/token');
    // The demo token has no ghost mode.
    $this->assertSame('guest', $sent['role']);
    $this->assertSame('Supervisor (observer)', $sent['name']);
    $this->assertSame(self::GHOST, $sent['ui_config']['TOOLBAR_BUTTONS']);
    $this->assertSame('true', $sent['ui_config']['applyMeetingSettings']);

    $this->postJson("/api/kit/host/sessions/$session/observe", ['name' => 'Quality lead'], $this->signHost())->assertOk()
      ->assertPath('join.displayName', 'Quality lead (observer)');
    // The host's own join keeps the use case's toolbar.
    $host = $this->postJson("/api/kit/host/sessions/$session/join", [], $this->signHost())->assertOk()->assertPath('join.conference.toolbar', $this->conference()->settings()['toolbar']);
    $this->assertFalse($host->has('join.observerVisible'));
  }

  /**
   * Only observer use cases signed in hosts and known sessions.
   */
  public function testOnlyObserverUseCasesSignedInHostsAndKnownSessions(): void {
    $this->fakeDemo();
    $session = $this->getJson('/api/kit/host/overview', $this->signHost())->json('upcoming.0.session.id');
    $this->postJson("/api/kit/host/sessions/$session/observe")->assertStatus(401)->assertJson(['error' => 'host_auth']);
    $this->postJson('/api/kit/host/sessions/s_nope/observe', [], $this->signHost())->assertStatus(404)->assertJson(['error' => 'not_found']);
    $this->useCase('telehealth');
    $this->postJson("/api/kit/host/sessions/$session/observe", [], $this->signHost())->assertStatus(404)->assertJson(['error' => 'not_found']);
    $this->assertSame([], $this->http->sent());
  }

  /**
   * Live the meeting has a ghost owner and the observer token is the owners moderator token.
   */
  public function testLiveTheMeetingHasGhostOwnerAndTheObserverTokenIsTheOwnersModeratorToken(): void {
    $this->liveMode();
    $this->fakeLive();
    $r = $this->kit()->createBooking(['name' => 'Jordan Reyes', 'email' => 'jordan@example.com', 'startsAt' => $this->firstFreeSlot()]);
    $schedule = $this->http->last('schedulemeeting');
    $this->assertSame(1, $schedule['ghost_owner']);
    $this->assertArrayNotHasKey('attend', $schedule);

    $join = $this->postJson("/api/kit/host/sessions/{$r['booking']['sessionId']}/observe", ['name' => 'Supervisor'], $this->signHost())->assertOk()->json('join');
    $this->assertSame('observer', $join['role']);
    $this->assertFalse($join['observerVisible']);
    $this->assertSame('live-jwt', $join['jwt']);
    $this->assertSame('Supervisor', $join['displayName']);
    $this->assertSame(self::GHOST, $join['conference']['toolbar']);
    $this->assertFalse($join['conference']['featureFlags']['recording.enabled']);

    $jwt = $this->http->last('getjwt');
    $this->assertSame('MHR1', $jwt['meeting_id']);
    $this->assertSame('observer', $jwt['app_user_id']);
    $this->assertSame('Supervisor', $jwt['app_user_name']);
    // MEETHOUR_USERNAME, the meeting owner.
    $this->assertSame('u', $jwt['app_user_email']);
    $this->assertSame('moderator', $jwt['role']);
    $this->assertSame(1, $jwt['is_host']);
    $this->assertSame(self::GHOST, $jwt['ui_config']['TOOLBAR_BUTTONS']);
    $this->assertSame('true', $jwt['ui_config']['applyMeetingSettings']);
    $this->assertArrayNotHasKey('contact_id', $jwt);
  }

  /**
   * Live other use cases schedule without a ghost owner.
   */
  public function testLiveOtherUseCasesScheduleWithoutGhostOwner(): void {
    $this->useCase('telehealth');
    $this->liveMode();
    $this->fakeLive();
    $this->kit()->createBooking(['name' => 'Jordan Reyes', 'email' => 'jordan@example.com', 'startsAt' => $this->firstFreeSlot()]);
    $this->assertArrayNotHasKey('ghost_owner', $this->http->last('schedulemeeting'));
  }

  /**
   * The host dashboard and the observer page.
   */
  public function testTheHostDashboardAndTheObserverPage(): void {
    $this->get('/host')->assertOk()->assertSee('"observer":{"button":"Observe silently"');
    $this->get('/host/session/s_1/observe')->assertOk()->assertSee('"role":"observer"')->assertSee('<title>Observing · Clinic</title>')
      ->assertSee('Demo: the observer is visible to others.')->assertSee('feather-eye-off');
    $this->useCase('telehealth');
    $this->get('/host')->assertSee('"observer":null');
    $this->get('/host/session/s_1/observe')->assertStatus(404)->assertSee('This page could not be found');
  }

}
