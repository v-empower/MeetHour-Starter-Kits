<?php

namespace Tests\Feature;

use App\Support\Conference;
use Illuminate\Support\Facades\Http;
use Inertia\Testing\AssertableInertia as Page;
use Tests\TestCase;

/** Silent observer (contract 1.1 › Silent observer): quality review watches a call with the read-only ghost toolbar. */
class ObserverTest extends TestCase
{
    private const GHOST = ['closedcaptions', 'filmstrip', 'fullscreen', 'hangup', 'horizontalstrip', 'stage', 'stageview', 'tileview', 'videoquality'];

    protected function setUp(): void
    {
        parent::setUp();
        $this->useCase('quality-review');
    }

    public function test_demo_the_observer_joins_as_a_visible_guest_with_the_ghost_toolbar(): void
    {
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

        $sent = $this->sent('demo/token');
        $this->assertSame('guest', $sent['role']); // the demo token has no ghost mode
        $this->assertSame('Supervisor (observer)', $sent['name']);
        $this->assertSame(self::GHOST, $sent['ui_config']['TOOLBAR_BUTTONS']);
        $this->assertSame('true', $sent['ui_config']['applyMeetingSettings']);

        $this->postJson("/api/kit/host/sessions/$session/observe", ['name' => 'Quality lead'], $this->signHost())->assertOk()
            ->assertJsonPath('join.displayName', 'Quality lead (observer)');
        // The host's own join keeps the use case's toolbar.
        $this->postJson("/api/kit/host/sessions/$session/join", [], $this->signHost())->assertOk()
            ->assertJsonPath('join.conference.toolbar', Conference::settings()['toolbar'])->assertJsonMissingPath('join.observerVisible');
    }

    public function test_only_observer_use_cases_signed_in_hosts_and_known_sessions(): void
    {
        $this->fakeDemo();
        $session = $this->getJson('/api/kit/host/overview', $this->signHost())->json('upcoming.0.session.id');
        $this->postJson("/api/kit/host/sessions/$session/observe")->assertStatus(401)->assertJson(['error' => 'host_auth']);
        $this->postJson('/api/kit/host/sessions/s_nope/observe', [], $this->signHost())->assertStatus(404)->assertJson(['error' => 'not_found']);
        $this->useCase('telehealth');
        $this->postJson("/api/kit/host/sessions/$session/observe", [], $this->signHost())->assertStatus(404)->assertJson(['error' => 'not_found']);
        Http::assertNothingSent();
    }

    public function test_live_the_meeting_has_a_ghost_owner_and_the_observer_token_is_the_owners_moderator_token(): void
    {
        $this->liveMode();
        $this->fakeLive();
        $r = $this->kit()->createBooking(['name' => 'Jordan Reyes', 'email' => 'jordan@example.com', 'startsAt' => $this->firstFreeSlot()]);
        $schedule = $this->sent('schedulemeeting');
        $this->assertSame(1, $schedule['ghost_owner']);
        $this->assertArrayNotHasKey('attend', $schedule);

        $join = $this->postJson("/api/kit/host/sessions/{$r['booking']['sessionId']}/observe", ['name' => 'Supervisor'], $this->signHost())->assertOk()->json('join');
        $this->assertSame('observer', $join['role']);
        $this->assertFalse($join['observerVisible']);
        $this->assertSame('live-jwt', $join['jwt']);
        $this->assertSame('Supervisor', $join['displayName']);
        $this->assertSame(self::GHOST, $join['conference']['toolbar']);

        $jwt = $this->sent('getjwt');
        $this->assertSame('MHR1', $jwt['meeting_id']);
        $this->assertSame('observer', $jwt['app_user_id']);
        $this->assertSame('Supervisor', $jwt['app_user_name']);
        $this->assertSame('u', $jwt['app_user_email']); // MEETHOUR_USERNAME, the meeting owner
        $this->assertSame('moderator', $jwt['role']);
        $this->assertSame(1, $jwt['is_host']);
        $this->assertSame(self::GHOST, $jwt['ui_config']['TOOLBAR_BUTTONS']);
        $this->assertSame('true', $jwt['ui_config']['applyMeetingSettings']);
        $this->assertFalse($join['conference']['featureFlags']['recording.enabled']);
        $this->assertArrayNotHasKey('contact_id', $jwt);
        Http::assertNotSent(fn ($req) => str_contains($req->url(), 'addcontact'));
    }

    public function test_live_other_use_cases_schedule_without_a_ghost_owner(): void
    {
        $this->useCase('telehealth');
        $this->liveMode();
        $this->fakeLive();
        $this->kit()->createBooking(['name' => 'Jordan Reyes', 'email' => 'jordan@example.com', 'startsAt' => $this->firstFreeSlot()]);
        $this->assertArrayNotHasKey('ghost_owner', $this->sent('schedulemeeting'));
    }

    public function test_the_host_dashboard_and_the_observer_page(): void
    {
        $this->get('/host')->assertOk()->assertInertia(fn (Page $p) => $p->where('observer.button', 'Observe silently')->where('observer.hint', 'You watch without being shown.'));
        $observe = $this->get('/host/session/s_1/observe')->assertOk()->assertSee('<title>Observing · Clinic</title>', false)
            ->assertInertia(fn (Page $p) => $p->component('HostMeeting')->where('role', 'observer')->where('id', 's_1')->where('observer.visible', 'Demo: the observer is visible to others.'));
        $this->assertStringContainsString('feather-eye-off', $observe->inertiaProps('icons.observer'));
        $this->useCase('telehealth');
        $this->get('/host')->assertInertia(fn (Page $p) => $p->where('observer', null));
        $this->get('/host/session/s_1/observe')->assertNotFound();
    }
}
