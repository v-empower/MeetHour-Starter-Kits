<?php

declare(strict_types=1);

namespace Drupal\Tests\meethour_kit\Kernel;

use Drupal\meethour_kit\Kit\Time;
use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\Attributes\RunTestsInSeparateProcesses;

/**
 * Tests the Meet Hour plan rules and white-label kits.
 *
 * Plans (Meet Hour code 1181 → 402 plan_required) and white-label (contract 1.1 › Use case features).
 */
#[Group('meethour_kit')]
#[RunTestsInSeparateProcesses]
final class PlansAndWhiteLabelTest extends KitKernelTestBase {
  private const PLAN_MISSING = ['success' => FALSE, 'code' => 1181, 'message' => 'Your plan does not include webinars.'];

  /**
   * Live a missing plan feature answers 402 plan required.
   */
  public function testLiveMissingPlanFeatureAnswers402PlanRequired(): void {
    $this->useCase('webinar');
    $this->liveMode();
    $this->fakeLive();
    $this->http->on('api.meethour.io/api/v1.2/webinar/schedule', FakeHttp::json(self::PLAN_MISSING, 403));
    $this->postJson('/api/kit/host/sessions', ['title' => 'Launch', 'startsAt' => Time::iso($this->startOfHourInDays(1))], $this->signHost())
      ->assertStatus(402)->assertExactJson(['error' => 'plan_required', 'plan' => 'webinar', 'message' => 'This needs the Meet Hour Webinar plan.']);
  }

  /**
   * Live plan required names the use cases plan on join too.
   */
  public function testLivePlanRequiredNamesTheUseCasesPlanOnJoinToo(): void {
    $this->liveMode();
    $this->fakeLive();
    $code = 1181;
    $this->http->on('api.meethour.io/api/v1.2/getjwt', function () use (&$code) {
        return FakeHttp::json(['success' => FALSE, 'code' => $code, 'message' => 'Not on this plan.'], 403);
    });
    $r = $this->kit()->createBooking(['name' => 'Jordan Reyes', 'email' => 'jordan@example.com', 'startsAt' => $this->firstFreeSlot()]);
    $this->kit()->admit($r['booking']['id']);
    $this->postJson("/api/kit/bookings/{$r['booking']['id']}/join", [], ['X-Booking-Token' => $r['guestToken']])
      ->assertStatus(402)->assertJson(['error' => 'plan_required', 'plan' => 'developer', 'message' => 'This needs the Meet Hour Developer plan.']);
    // Other Meet Hour errors stay 502 meethour.
    $code = 1100;
    $this->postJson("/api/kit/host/sessions/{$r['booking']['sessionId']}/join", [], $this->signHost())->assertStatus(502)->assertJson(['error' => 'meethour', 'code' => 1100]);
  }

  /**
   * Demo mode needs no plan.
   */
  public function testDemoModeNeedsNoPlan(): void {
    $this->useCase('webinar');
    $this->http->on('api.meethour.io/*', FakeHttp::json(['success' => FALSE, 'reason' => 'failed', 'code' => 1181], 403));
    $session = $this->getJson('/api/kit/sessions')->json('sessions.0.id');
    $this->postJson("/api/kit/host/sessions/$session/join", [], $this->signHost())->assertStatus(503)->assertJson(['error' => 'demo_unavailable']);
  }

  /**
   * The host dashboard shows the webinar plan badge.
   */
  public function testTheHostDashboardShowsTheWebinarPlanBadge(): void {
    $this->useCase('webinar');
    $this->get('/host')->assertOk()->assertSee('"plan":"webinar"')->assertSee('"planBadge":"Needs the Meet Hour Webinar plan in live mode"');
    $this->useCase('telehealth');
    $this->get('/host')->assertSee('"plan":"developer"')->assertSee('"planBadge":null');
  }

  /**
   * White label sends the catalog preset without Meet Hour branding.
   */
  public function testWhiteLabelSendsTheCatalogPresetWithoutMeetHourBranding(): void {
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
    $this->postJson("/api/kit/host/sessions/$session/join", [], $this->signHost())->assertOk()->assertPath('join.conference.config.prejoinPageEnabled', FALSE);
    $sent = $this->http->last('demo/token');
    $this->assertSame('false', $sent['ui_config']['SHOW_MEET_HOUR_WATERMARK']);
    $this->assertSame('true', $sent['ui_config']['SHOW_POWERED_BY']);
    $this->assertFalse($sent['config']['prejoinPageEnabled']);
  }

  /**
   * White label live uses the brand name logo and the kits own domain.
   */
  public function testWhiteLabelLiveUsesTheBrandNameLogoAndTheKitsOwnDomain(): void {
    $this->useCase('white-label');
    $this->theme('my-brand');
    $this->env(['KIT_BRAND_NAME' => 'Bright Dental', 'KIT_BRAND_LOGO_URL' => 'https://cdn.example.com/logo.png', 'MEETHOUR_CONFERENCE_DOMAIN' => 'video.brightdental.example']);
    $this->liveMode();
    $this->fakeLive();
    $r = $this->kit()->createBooking(['name' => 'Jordan Reyes', 'email' => 'jordan@example.com', 'startsAt' => $this->firstFreeSlot()]);
    $this->assertContains('ENABLE_EMBEED_MEETING', $this->http->last('schedulemeeting')['options']);
    $join = $this->kit()->hostJoin($r['booking']['sessionId'])['join'];
    $this->assertSame('video.brightdental.example', $join['domain']);
    $this->assertStringStartsWith('https://video.brightdental.example/MHR1?', $join['joinUrl']);
    $ui = $this->http->last('getjwt')['ui_config'];
    $this->assertSame('false', $ui['SHOW_MEET_HOUR_WATERMARK']);
    $this->assertSame('true', $ui['HIDE_DEEP_LINKING_LOGO']);
    $this->assertSame('Bright Dental', $ui['APP_NAME']);
    $this->assertSame('https://cdn.example.com/logo.png', $ui['DEFAULT_LOGO_URL']);
    $this->assertSame($this->conference()->settings()['toolbar'], $ui['TOOLBAR_BUTTONS']);
    // Straight in: the embed gets prejoinPageEnabled false (the token's Config Settings follow configSource).
    $this->assertFalse($join['conference']['config']->prejoinPageEnabled);
  }

  /**
   * White label pages drop the video by Meet Hour line.
   */
  public function testWhiteLabelPagesDropTheVideoByMeetHourLine(): void {
    $this->get('/')->assertSee('Video meetings by');
    $this->useCase('white-label');
    foreach (['/', '/book', '/host', '/visit/b_1', '/visit/b_1/waiting'] as $page) {
      $this->get($page)->assertOk()->assertDontSee('Video meetings by')->assertDontSee('href="https://meethour.io"')->assertSee('Photo: Unsplash');
    }
  }

}
