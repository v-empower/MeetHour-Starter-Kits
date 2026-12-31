<?php

declare(strict_types=1);

namespace Drupal\Tests\meethour_kit\Kernel;

use Drupal\meethour_kit\Kit\Kit;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\Attributes\RunTestsInSeparateProcesses;

/**
 * Tests the kit's pages.
 *
 * Every page renders with the theme and the use case's texts.
 */
#[Group('meethour_kit')]
#[RunTestsInSeparateProcesses]
final class PagesTest extends KitKernelTestBase {

  /**
   * All 18 use cases of the catalog (each flow, and the paid, shop, white-label and observer ones). */
  public static function useCases(): array {
    return array_map(fn ($k) => [$k], ['telehealth', 'booking', 'classroom', 'webinar', 'support', 'interviews', 'paid-sessions', 'sales-demos', 'town-hall',
      'virtual-tours', 'field-help', 'live-shopping', 'marketplace', 'citizen-services', 'team-meetings', 'fundraising', 'white-label', 'quality-review']);
  }

  /**
   * Every page renders for each use case.
   */
  #[DataProvider('useCases')]
  public function testEveryPageRendersForEachUseCase(string $key): void {
    $this->useCase($key);
    $u = $this->kitConfig()->useCase();
    $t = $this->kitConfig()->theme();
    $this->get('/')->assertOk()
      ->assertSee(self::e($t['texts']['text1']))->assertSee(self::e($t['texts']['features_title']))->assertSee(self::e($t['texts']['video_title']))
      ->assertSee('How it works')->assertSee(self::e($this->kitConfig()->fill($u['copy']['cta'])))->assertSee('/themes/clinic.jpg')
      ->assertSee('Demo mode: sample data and a 10-minute test meeting')->assertSee('class="feather feather-')
      ->assertSee('/css/kit.css?v=')->assertSee('/js/kit.js?v=');
    $this->get('/book')->assertOk()->assertSee('<title>Book · Clinic</title>')->assertSee('id="book-form"')
      ->assertSee(self::e($this->kitConfig()->fill($u['flow'] === 'queue' ? $u['copy']['cta'] : $u['copy']['book']['title'])))->assertSee('/js/book.js');
    $this->get('/visit/b_abc/waiting?t=x')->assertOk()->assertSee('id="waiting"')->assertSee('id="kit-data"')->assertSee('/js/waiting.js');
    $this->get('/visit/b_abc?t=x')->assertOk()->assertSee('Getting your ' . $u['session']['noun'] . ' ready…')->assertSee('/js/visit.js');
    $this->get('/host')->assertOk()->assertSee('<title>Host dashboard · Clinic</title>')->assertSee('id="host"')->assertSee('/js/host.js');
    $this->get('/host/session/s_abc')->assertOk()->assertSee('Starting…')->assertSee('"role":"host"');
  }

  /**
   * The home page follows kit theme.
   */
  public function testTheHomePageFollowsKitTheme(): void {
    foreach (['education', 'events', 'fitness', 'legal'] as $key) {
      $this->theme($key);
      $t = $this->kitConfig()->theme();
      $this->get('/')->assertOk()->assertSee("/themes/$key.jpg")->assertSee(self::e($t['texts']['text1']))->assertSee('<title>' . self::e($t['name']) . '</title>');
    }
  }

  /**
   * The header links follow the use case.
   */
  public function testTheHeaderLinksFollowTheUseCase(): void {
    $this->get('/')->assertSee('href="/book">Book a video visit</a>')->assertSee('href="/host">Clinician</a>')
      ->assertSee('href="/book">Book a video visit →</a>');
    $this->useCase('webinar');
    $this->get('/')->assertSee('href="/host">Organiser</a>');
  }

  /**
   * The page data carries the texts for the scripts.
   */
  public function testThePageDataCarriesTheTextsForTheScripts(): void {
    $this->get('/host')->assertSee('"hint":"demo"')->assertSee('"hostLabel":"Clinician"')->assertSee('"title":"Clinician dashboard"');
    $this->get('/visit/b_1/waiting')->assertSee('"admit":true')->assertSee('"doneText":');
    $this->liveMode();
    $this->get('/host')->assertSee('"hint":null')->assertSee('"live":true')->assertDontSee('Demo mode: sample data');
  }

  /**
   * Page data cannot break out of its script element.
   */
  public function testPageDataCannotBreakOutOfItsScriptElement(): void {
    $this->writeKitConfig(['theme' => 'my-brand', 'useCase' => 'telehealth', 'brand' => ['name' => '</script><script>alert(1)</script>']]);
    $html = $this->get('/host')->assertOk()->body();
    $this->assertStringNotContainsString('<script>alert(1)', $html);
    // The title, escaped.
    $this->assertStringContainsString('&lt;/script&gt;&lt;script&gt;alert(1)', $html);
  }

  /**
   * Demo bookings say nothing is scheduled ahead and live hosts see scheduled meetings.
   */
  public function testDemoBookingsSayNothingIsScheduledAheadAndLiveHostsSeeScheduledMeetings(): void {
    $booked = $this->kitConfig()->useCase()['copy']['demo']['booked'];
    $this->assertStringStartsWith('Demo mode:', $booked);
    $this->get('/visit/b_1/waiting')->assertOk()->assertSee('"demoNote":"Demo mode: no Meet Hour account is connected')->assertDontSee('"demoNote":null');
    $this->get('/host')->assertSee('"scheduledLabel":"Scheduled on Meet Hour"');
    $this->liveMode();
    $this->get('/visit/b_1/waiting')->assertSee('"demoNote":null');
  }

  /**
   * The kit's own "not found" pages are themed; other paths belong to Drupal.
   */
  public function testKitNotFoundPagesAreThemed(): void {
    // The silent observer page of a use case without it, and an unknown theme photo.
    $this->get('/host/session/s_1/observe')->assertStatus(404)->assertSee('This page could not be found')->assertSee('class="brand"');
    $this->get('/themes/nope.jpg')->assertStatus(404)->assertSee('This page could not be found');
    // Drupal answers the rest (its own pages, or its own "not found").
    $this->get('/visit/b_1/extra/path')->assertStatus(404)->assertDontSee('class="brand"');
  }

  /**
   * A missing catalog is a JSON error.
   */
  public function testMissingCatalogIsJsonError(): void {
    Kit::$catalogPath = sys_get_temp_dir() . '/no-kit-here/catalog.json';
    $this->getJson('/api/kit/health')->assertStatus(500)->assertJson(['error' => 'server']);
  }

  /**
   * Installing the module makes /kit the front page; uninstalling puts the previous front page back.
   */
  public function testInstallSetsTheFrontPageAndUninstallRestoresIt(): void {
    $this->assertSame('/kit', $this->config('system.site')->get('page.front'));
    $this->get('/')->assertOk()->assertSee('class="hero"');
    $this->get('/kit')->assertOk()->assertSee('class="hero"');
    meethour_kit_uninstall(FALSE);
    $this->assertSame('/user/login', $this->config('system.site')->get('page.front'));
  }

}
