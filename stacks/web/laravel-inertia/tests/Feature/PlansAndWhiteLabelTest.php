<?php

namespace Tests\Feature;

use App\Support\Conference;
use Illuminate\Support\Facades\Http;
use Inertia\Testing\AssertableInertia as Page;
use Tests\TestCase;

/** Plans (Meet Hour code 1181 → 402 plan_required) and white-label (contract 1.1 › Use case features). */
class PlansAndWhiteLabelTest extends TestCase
{
    private const PLAN_MISSING = ['success' => false, 'code' => 1181, 'message' => 'Your plan does not include webinars.'];

    public function test_live_a_missing_plan_feature_answers_402_plan_required(): void
    {
        $this->useCase('webinar');
        $this->liveMode();
        $this->fakeLive(['api.meethour.test/api/v1.2/webinar/schedule' => Http::response(self::PLAN_MISSING, 403)]);
        $start = now()->addDay()->startOfHour()->toIso8601ZuluString();
        $this->postJson('/api/kit/host/sessions', ['title' => 'Launch', 'startsAt' => $start], $this->signHost())
            ->assertStatus(402)->assertExactJson(['error' => 'plan_required', 'plan' => 'webinar', 'message' => 'This needs the Meet Hour Webinar plan.']);
    }

    public function test_live_plan_required_names_the_use_cases_plan_on_join_too(): void
    {
        $this->liveMode();
        $code = 1181;
        $this->fakeLive(['api.meethour.test/api/v1.2/getjwt' => function () use (&$code) {
            return Http::response(['success' => false, 'code' => $code, 'message' => 'Not on this plan.'], 403);
        }]);
        $r = $this->kit()->createBooking(['name' => 'Jordan Reyes', 'email' => 'jordan@example.com', 'startsAt' => $this->firstFreeSlot()]);
        $this->kit()->admit($r['booking']['id']);
        $this->postJson("/api/kit/bookings/{$r['booking']['id']}/join", [], ['X-Booking-Token' => $r['guestToken']])
            ->assertStatus(402)->assertJson(['error' => 'plan_required', 'plan' => 'developer', 'message' => 'This needs the Meet Hour Developer plan.']);
        // Other Meet Hour errors stay 502 meethour.
        $code = 1100;
        $this->postJson("/api/kit/host/sessions/{$r['booking']['sessionId']}/join", [], $this->signHost())->assertStatus(502)->assertJson(['error' => 'meethour', 'code' => 1100]);
    }

    public function test_demo_mode_needs_no_plan(): void
    {
        $this->useCase('webinar');
        Http::fake(['api.meethour.test/*' => Http::response(['success' => false, 'reason' => 'failed', 'code' => 1181], 403)]);
        $session = $this->getJson('/api/kit/sessions')->json('sessions.0.id');
        $this->postJson("/api/kit/host/sessions/$session/join", [], $this->signHost())->assertStatus(503)->assertJson(['error' => 'demo_unavailable']);
    }

    public function test_the_host_dashboard_shows_the_webinar_plan_badge(): void
    {
        $this->useCase('webinar');
        $this->get('/host')->assertOk()->assertInertia(fn (Page $p) => $p->where('plan', 'webinar')->where('planBadge', 'Needs the Meet Hour Webinar plan in live mode'));
        $this->useCase('telehealth');
        $this->get('/host')->assertInertia(fn (Page $p) => $p->where('plan', 'developer')->where('planBadge', null));
    }

    public function test_white_label_sends_the_catalog_preset_without_meet_hour_branding(): void
    {
        $this->useCase('white-label');
        $settings = $this->getJson('/api/kit/host/conference', $this->signHost())->assertOk()->json('settings');
        $this->assertSame('false', $settings['ui']['SHOW_MEET_HOUR_WATERMARK']);
        $this->assertSame('true', $settings['ui']['SHOW_POWERED_BY']);
        $this->assertSame('true', $settings['ui']['HIDE_DEEP_LINKING_LOGO']);
        $this->assertSame('true', $settings['ui']['disablePrejoinFooter']);
        $this->assertSame('Clinic', $settings['ui']['APP_NAME']);
        $this->assertFalse($settings['config']['prejoinPageEnabled']);
        $this->assertContains('ENABLE_EMBEED_MEETING', $settings['meetingOptions']);

        // Demo: the token carries the preset.
        $this->fakeDemo();
        $session = $this->getJson('/api/kit/host/overview', $this->signHost())->json('upcoming.0.session.id');
        $this->postJson("/api/kit/host/sessions/$session/join", [], $this->signHost())->assertOk()->assertJsonPath('join.conference.config.prejoinPageEnabled', false);
        $sent = $this->sent('demo/token');
        $this->assertSame('false', $sent['ui_config']['SHOW_MEET_HOUR_WATERMARK']);
        $this->assertSame('true', $sent['ui_config']['SHOW_POWERED_BY']);
        $this->assertFalse($sent['config']['prejoinPageEnabled']);
    }

    public function test_white_label_live_uses_the_brand_name_logo_and_the_kits_own_domain(): void
    {
        $this->useCase('white-label');
        $this->theme('my-brand');
        config(['kit.brand.name' => 'Bright Dental', 'kit.brand.logo_url' => 'https://cdn.example.com/logo.png', 'kit.meethour.conference_domain' => 'video.brightdental.example']);
        $this->liveMode();
        $this->fakeLive();
        $r = $this->kit()->createBooking(['name' => 'Jordan Reyes', 'email' => 'jordan@example.com', 'startsAt' => $this->firstFreeSlot()]);
        $this->assertContains('ENABLE_EMBEED_MEETING', $this->sent('schedulemeeting')['options']);
        $join = $this->kit()->hostJoin($r['booking']['sessionId'])['join'];
        $this->assertSame('video.brightdental.example', $join['domain']);
        $this->assertStringStartsWith('https://video.brightdental.example/MHR1?', $join['joinUrl']);
        $ui = $this->sent('getjwt')['ui_config'];
        $this->assertSame('false', $ui['SHOW_MEET_HOUR_WATERMARK']);
        $this->assertSame('true', $ui['HIDE_DEEP_LINKING_LOGO']);
        $this->assertSame('Bright Dental', $ui['APP_NAME']);
        $this->assertSame('https://cdn.example.com/logo.png', $ui['DEFAULT_LOGO_URL']);
        $this->assertSame(Conference::settings()['toolbar'], $ui['TOOLBAR_BUTTONS']);
        // Straight in: the embed gets prejoinPageEnabled false (the token's Config Settings follow configSource).
        $this->assertFalse($join['conference']['config']->prejoinPageEnabled);
    }

    public function test_white_label_pages_drop_the_video_by_meet_hour_line(): void
    {
        // The footer line is in resources/js/layouts/KitLayout.vue (tests/js/pages.test.js renders both ways).
        $this->get('/')->assertInertia(fn (Page $p) => $p->where('kit.whiteLabel', false));
        $this->useCase('white-label');
        foreach (['/', '/book', '/host', '/visit/b_1', '/visit/b_1/waiting'] as $page) {
            $this->get($page)->assertOk()->assertInertia(fn (Page $p) => $p->where('kit.whiteLabel', true))->assertDontSee('meethour.io', false);
        }
    }
}
