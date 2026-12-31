<?php

declare(strict_types=1);

namespace Drupal\Tests\meethour_kit\Unit;

use Drupal\Tests\UnitTestCase;
use Drupal\meethour_kit\Kit\KitService;
use Drupal\meethour_kit\Kit\MeetHour;
use Drupal\meethour_kit\Kit\MeetHourError;
use Drupal\meethour_kit\Kit\Money;
use Drupal\meethour_kit\Kit\Theme;
use Drupal\meethour_kit\Kit\Time;
use PHPUnit\Framework\Attributes\Group;

/**
 * Tests the small pure helpers: money, times, Meet Hour date parts, join links, errors and colour maths.
 */
#[Group('meethour_kit')]
final class FormatTest extends UnitTestCase {

  /**
   * {@inheritdoc}
   */
  protected function tearDown(): void {
    Time::freeze(NULL);
    parent::tearDown();
  }

  /**
   * Minor units as text, with the zero-decimal currencies and unknown currencies by code.
   */
  public function testMoney(): void {
    $this->assertSame('$32.00', Money::format(3200, 'USD'));
    $this->assertSame('€18.50', Money::format(1850, 'eur'));
    $this->assertSame('¥500', Money::format(500, 'JPY'));
    $this->assertSame('12.00 CHF', Money::format(1200, 'CHF'));
    $this->assertSame('$1,234.56', Money::format(123456, 'USD'));
  }

  /**
   * Instants are milliseconds, written as ISO-8601 UTC with milliseconds; requests may send any ISO form.
   */
  public function testTimes(): void {
    $this->assertSame('2026-12-30T10:00:00.000Z', Time::iso(1798624800000));
    $this->assertSame('1969-12-31T23:59:59.999Z', Time::iso(-1));
    $this->assertSame(1798624800000, Time::ms('2026-12-30T10:00:00.000Z'));
    $this->assertSame(1798624800250, Time::parse('2026-12-30T11:00:00.25+01:00'));
    $this->assertSame(1798588800000, Time::parse('2026-12-30'));
    $this->assertNull(Time::parse('tomorrow'));
    $this->assertNull(Time::parse(['2026-12-30']));
    $this->assertSame(Time::ms('2026-12-30T08:30:00Z'), Time::zoned('2026-12-30', 9, 30, 'Europe/Berlin'));
    Time::freeze(1798624800000);
    $this->assertSame('2026-12-30T10:00:00.000Z', Time::now());
  }

  /**
   * Meet Hour's schedule API takes the date, a 12-hour time and AM/PM in the kit's time zone.
   */
  public function testScheduleParts(): void {
    $this->assertSame(['meeting_date' => '30-12-2026', 'meeting_time' => '03:30', 'meeting_meridiem' => 'PM'], MeetHour::scheduleParts(Time::ms('2026-12-30T14:30:00Z'), 'Europe/Berlin'));
    $this->assertSame(['meeting_date' => '31-12-2026', 'meeting_time' => '12:00', 'meeting_meridiem' => 'AM'], MeetHour::scheduleParts(Time::ms('2026-12-30T23:00:00Z'), 'Europe/Berlin'));
  }

  /**
   * A person's own link: https://<domain>/<meetingId>?pcode=<passcode>&mt=<jwt>, no pcode without a passcode.
   */
  public function testJoinUrl(): void {
    $this->assertSame('https://meethour.io/MHR1?pcode=pw&mt=a.b.c', KitService::joinUrl('meethour.io', 'MHR1', 'pw', 'a.b.c'));
    $this->assertSame('https://meethour.io/KitTest1?mt=a.b.c', KitService::joinUrl('meethour.io', 'KitTest1', '', 'a.b.c'));
  }

  /**
   * Meet Hour errors: plan_required (live, code 1181), meethour (live), demo_unavailable (demo).
   */
  public function testMeetHourErrorAnswers(): void {
    $plan = new MeetHourError('Not on this plan.', 403, 1181);
    $this->assertSame([402, ['error' => 'plan_required', 'plan' => 'webinar', 'message' => 'This needs the Meet Hour Webinar plan.']], $plan->answer('live', 'webinar'));
    $this->assertSame(503, $plan->answer('demo', 'webinar')[0]);
    $this->assertSame([502, ['error' => 'meethour', 'message' => 'Bad', 'code' => 7]], (new MeetHourError('Bad', 500, 7))->answer('live', 'developer'));
    $this->assertSame('demo_unavailable', (new MeetHourError('Off', 503, 'unavailable'))->answer('demo', 'developer')[1]['error']);
  }

  /**
   * Colour maths: mixing, WCAG contrast, darkening until text is readable, and the page's CSS rules.
   */
  public function testColours(): void {
    $this->assertSame('#808080', Theme::mix('#000000', '#ffffff', 0.5));
    $this->assertEqualsWithDelta(21.0, Theme::contrast('#000000', '#ffffff'), 0.001);
    $this->assertGreaterThanOrEqual(4.5, Theme::contrast(Theme::readableOn('#7dd3fc', '#ffffff'), '#ffffff'));
    $this->assertSame([255, 0, 0], Theme::hexToRgb('#f00'));
    $this->assertSame('#000000', Theme::safe('red;}body{display:none'));
    $css = Theme::css(['colors' => ['primary' => '#0ea5e9', 'primary_hover' => '#0284c7', 'dark' => '#0c4a6e', 'accent' => '#f59e0b']]);
    $this->assertStringStartsWith(':root{--primary:', $css);
    $this->assertStringContainsString('@media (prefers-color-scheme: dark){:root:not([data-scheme="light"]){', $css);
    $this->assertStringContainsString(':root[data-scheme="dark"]{', $css);
  }

}
