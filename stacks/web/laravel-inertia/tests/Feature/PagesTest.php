<?php

namespace Tests\Feature;

use App\Http\Middleware\HandleInertiaRequests;
use App\Support\Kit;
use Illuminate\Http\Request;
use Inertia\Testing\AssertableInertia as Page;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/** Every page renders as its Vue page (resources/js/pages) with the theme and the use case's texts as props. */
class PagesTest extends TestCase
{
    /** All 18 use cases of the catalog (each flow, and the paid, shop, white-label and observer ones). */
    public static function useCases(): array
    {
        return array_map(fn ($k) => [$k], ['telehealth', 'booking', 'classroom', 'webinar', 'support', 'interviews', 'paid-sessions', 'sales-demos', 'town-hall',
            'virtual-tours', 'field-help', 'live-shopping', 'marketplace', 'citizen-services', 'team-meetings', 'fundraising', 'white-label', 'quality-review']);
    }

    #[DataProvider('useCases')]
    public function test_every_page_renders_for_each_use_case(string $key): void
    {
        $this->useCase($key);
        $u = Kit::useCase();
        $t = Kit::theme();
        $cta = $u['flow'] === 'queue' || in_array('book', $u['pages'], true) ? '/book' : '/host';

        $home = $this->get('/')->assertOk()->assertSee('<title>Clinic</title>', false)->assertSee('/css/kit.css?v=', false)
            ->assertSee('<script data-page="app" type="application/json">', false)->assertSee($t['texts']['text1']);
        $home->assertInertia(fn (Page $p) => $p->component('Home')->where('theme.key', 'clinic')->where('useCase.key', $key)
            ->where('theme.texts.text1', $t['texts']['text1'])->where('useCase.copy.cta', $u['copy']['cta'])
            ->where('photo', '/themes/clinic.jpg')->where('cta', $cta)->where('kit.mode', 'demo')->where('kit.appName', 'Clinic')
            ->has('icons.features', count($t['texts']['features']))->has('icons.videoFeatures', count($t['texts']['videofeatures'])));
        $this->assertStringContainsString('class="feather feather-'.$t['featureIcons'][0], $home->inertiaProps('icons.features.0'));

        $this->get('/book')->assertOk()->assertSee('<title>Book · Clinic</title>', false)
            ->assertInertia(fn (Page $p) => $p->component('Book')->where('flow', $u['flow'])->where('copy', $u['copy']['book'])
                ->where('heading', Kit::fill($u['flow'] === 'queue' ? $u['copy']['cta'] : $u['copy']['book']['title'])));
        $this->get('/visit/b_abc/waiting?t=x')->assertOk()->assertSee('<title>Waiting room · Clinic</title>', false)
            ->assertInertia(fn (Page $p) => $p->component('Waiting')->where('id', 'b_abc')->where('admit', (bool) $u['admit'])->where('flow', $u['flow'])
                ->where('copy.title', $u['copy']['waiting']['title']));
        $this->get('/visit/b_abc?t=x')->assertOk()->assertSee('<title>Video call · Clinic</title>', false)
            ->assertInertia(fn (Page $p) => $p->component('Visit')->where('id', 'b_abc')->where('copy', $u['copy']['visit'])->where('kit.vars.noun', $u['session']['noun']));
        $this->get('/host')->assertOk()->assertSee('<title>Host dashboard · Clinic</title>', false)
            ->assertInertia(fn (Page $p) => $p->component('Host')->where('heading', Kit::fill($u['copy']['host']['title']))->where('flow', $u['flow'])
                ->where('copy', $u['copy']['host'])->where('session', $u['session']));
        $this->get('/host/session/s_abc')->assertOk()->assertSee('<title>Host · Clinic</title>', false)
            ->assertInertia(fn (Page $p) => $p->component('HostMeeting')->where('role', 'host')->where('id', 's_abc')->where('hostLabel', $u['hostLabel']));
    }

    public function test_the_home_page_follows_kit_theme(): void
    {
        foreach (['education', 'events', 'fitness', 'legal'] as $key) {
            $this->theme($key);
            $t = Kit::theme();
            $this->get('/')->assertOk()->assertSee($t['texts']['text1'])->assertSee('<title>'.e($t['name']).'</title>', false)
                ->assertInertia(fn (Page $p) => $p->component('Home')->where('theme.key', $key)->where('photo', "/themes/$key.jpg")->where('kit.appName', $t['name']));
        }
    }

    public function test_the_header_links_follow_the_use_case(): void
    {
        $this->get('/')->assertInertia(fn (Page $p) => $p->where('kit.bookLink', true)->where('kit.bookLabel', 'Book a video visit')->where('kit.hostLabel', 'Clinician')
            ->where('cta', '/book')->where('useCase.copy.cta', 'Book a video visit'));
        $this->useCase('webinar');
        $this->get('/')->assertInertia(fn (Page $p) => $p->where('kit.hostLabel', 'Organiser'));
    }

    public function test_the_page_props_carry_the_texts_for_the_pages(): void
    {
        $this->get('/host')->assertInertia(fn (Page $p) => $p->where('hint', 'demo')->where('hostLabel', 'Clinician')->where('heading', 'Clinician dashboard')->where('live', false));
        $this->get('/visit/b_1/waiting')->assertInertia(fn (Page $p) => $p->where('admit', true)->has('copy.doneText'));
        $this->liveMode();
        $this->get('/host')->assertInertia(fn (Page $p) => $p->where('hint', null)->where('live', true)->where('kit.mode', 'live'));
    }

    public function test_demo_bookings_say_nothing_is_scheduled_ahead_and_live_hosts_see_scheduled_meetings(): void
    {
        $booked = Kit::useCase()['copy']['demo']['booked'];
        $this->assertStringStartsWith('Demo mode: no Meet Hour account is connected', $booked);
        $this->get('/visit/b_1/waiting')->assertOk()->assertInertia(fn (Page $p) => $p->where('demoNote', $booked));
        $this->get('/host')->assertInertia(fn (Page $p) => $p->where('scheduledLabel', 'Scheduled on Meet Hour'));
        $this->liveMode();
        $this->get('/visit/b_1/waiting')->assertInertia(fn (Page $p) => $p->where('demoNote', null));
    }

    public function test_no_host_or_observer_token_without_the_host_code(): void
    {
        $session = $this->getJson('/api/kit/host/overview', $this->signHost())->json('upcoming.0.session.id');
        $this->postJson("/api/kit/host/sessions/$session/join")->assertStatus(401)->assertJson(['error' => 'host_auth']);
        $this->postJson("/api/kit/host/sessions/$session/join", [], ['X-Host-Code' => 'wrong'])->assertStatus(401);
        $this->useCase('quality-review');
        $this->postJson("/api/kit/host/sessions/$session/observe")->assertStatus(401);
    }

    public function test_unknown_pages_are_themed_404s(): void
    {
        $this->get('/nowhere')->assertNotFound()->assertSee('<title>Not found · Clinic</title>', false)
            ->assertInertia(fn (Page $p) => $p->component('NotFound')->where('kit.appName', 'Clinic'));
        $this->getJson('/api/kit/nowhere')->assertNotFound()->assertJson(['error' => 'not_found']);
    }

    public function test_inertia_visits_answer_with_the_page_as_json(): void
    {
        $version = (string) app(HandleInertiaRequests::class)->version(Request::create('/'));
        $this->get('/book', ['X-Inertia' => 'true', 'X-Inertia-Version' => $version, 'X-Requested-With' => 'XMLHttpRequest'])
            ->assertOk()->assertHeader('X-Inertia', 'true')
            ->assertJsonPath('component', 'Book')->assertJsonPath('props.title', 'Book')->assertJsonPath('props.kit.appName', 'Clinic');
    }
}
