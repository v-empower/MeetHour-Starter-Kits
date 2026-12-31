<?php

use CodeIgniter\Router\RouteCollection;

/**
 * The kit's routes: the pages, the kit API (contract/kit-api.md, 1.1) under /api/kit and the two webhook receivers.
 * Unknown addresses go to App\Controllers\Errors::notFound (app/Config/Routing.php › $override404): JSON under /api,
 * the themed "not found" page elsewhere.
 *
 * @var RouteCollection $routes
 */

// Ids are opaque: letters, digits, "_" and "-".
$routes->addPlaceholder('id', '[A-Za-z0-9_-]+');

// GET routes answer HEAD too (health checks, link previews).
$get = static fn (string $from, string $to, array $options = []) => $routes->match(['GET', 'HEAD'], $from, $to, $options);

// ---- Pages -------------------------------------------------------------------------------------------------------
$get('/', 'Pages::home');
$get('book', 'Pages::book');
$get('visit/(:id)/waiting', 'Pages::waiting/$1');
$get('visit/(:id)', 'Pages::visit/$1');
$get('host', 'Pages::host');
$get('host/session/(:id)', 'Pages::hostSession/$1');
$get('host/session/(:id)/observe', 'Pages::hostObserve/$1');

// ---- Kit API -----------------------------------------------------------------------------------------------------
$get('api/kit/health', 'KitApi::health');
$get('api/kit/config', 'KitApi::config');
$get('api/kit/slots', 'KitApi::slots');
$get('api/kit/sessions', 'KitApi::sessions');
$routes->post('api/kit/bookings', 'KitApi::createBooking');
$get('api/kit/bookings/(:id)', 'KitApi::booking/$1');
$routes->post('api/kit/bookings/(:id)/checkin', 'KitApi::checkin/$1');
$routes->post('api/kit/bookings/(:id)/join', 'KitApi::join/$1');
$routes->post('api/kit/bookings/(:id)/pay', 'KitApi::pay/$1');
$get('api/kit/products', 'KitApi::products');
$routes->post('api/kit/orders', 'KitApi::createOrder');
$get('api/kit/orders/(:id)', 'KitApi::order/$1');

$routes->post('api/kit/host/login', 'KitApi::hostLogin');
$routes->post('api/kit/host/logout', 'KitApi::hostLogout');

// Host endpoints: the kit_host cookie (web) or X-Host-Code (mobile); 401 host_auth otherwise (app/Filters/HostAuth.php).
$routes->group('api/kit/host', ['filter' => 'hostauth'], static function (RouteCollection $routes) use ($get): void {
    $get('overview', 'KitApi::overview');
    $routes->post('sessions', 'KitApi::createSession');
    $routes->post('bookings/(:id)/admit', 'KitApi::admit/$1');
    $routes->post('sessions/(:id)/join', 'KitApi::hostJoin/$1');
    $routes->post('sessions/(:id)/observe', 'KitApi::hostObserve/$1');
    $get('contacts', 'KitApi::contacts');
    $get('recordings', 'KitApi::recordings');
    $routes->post('webhook-test', 'KitApi::webhookTest');
    $get('conference', 'KitApi::conference');
    $routes->post('conference', 'KitApi::saveConference');
    $routes->post('conference/reset', 'KitApi::resetConference');
    // Anything else under /api/kit/host: 401 without the host code, 404 with it.
    $routes->match(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'], '(:any)', 'KitApi::notFound');
});

// ---- Webhooks (signature checked before anything is stored) -----------------------------------------------------
$routes->post('api/webhooks/meethour', 'Webhooks::meethour');
$routes->post('api/webhooks/stripe', 'Webhooks::stripe');
