<?php

// The kit API (contract/kit-api.md, 1.1) under /api/kit, and the Meet Hour and Stripe webhook receivers. The web pages
// and the mobile app both call it. JSON in and out; errors are { error, message }.

use App\Http\Controllers\KitApiController as Kit;
use App\Http\Controllers\WebhookController;
use App\Http\Middleware\EnsureHost;
use Illuminate\Support\Facades\Route;

$id = '[A-Za-z0-9_-]+';

Route::prefix('kit')->group(function () use ($id) {
    Route::get('health', [Kit::class, 'health']);
    Route::get('config', [Kit::class, 'config']);
    Route::get('slots', [Kit::class, 'slots']);
    Route::get('sessions', [Kit::class, 'sessions']);
    Route::post('bookings', [Kit::class, 'createBooking']);
    Route::get('bookings/{id}', [Kit::class, 'booking'])->where('id', $id);
    Route::post('bookings/{id}/checkin', [Kit::class, 'checkin'])->where('id', $id);
    Route::post('bookings/{id}/join', [Kit::class, 'join'])->where('id', $id);
    Route::post('bookings/{id}/pay', [Kit::class, 'pay'])->where('id', $id);
    Route::get('products', [Kit::class, 'products']);
    Route::post('orders', [Kit::class, 'createOrder']);
    Route::get('orders/{id}', [Kit::class, 'order'])->where('id', $id);

    Route::post('host/login', [Kit::class, 'hostLogin'])->middleware('throttle:30,1');
    Route::post('host/logout', [Kit::class, 'hostLogout']);

    Route::prefix('host')->middleware(EnsureHost::class)->group(function () use ($id) {
        Route::get('overview', [Kit::class, 'overview']);
        Route::post('sessions', [Kit::class, 'createSession']);
        Route::post('bookings/{id}/admit', [Kit::class, 'admit'])->where('id', $id);
        Route::post('sessions/{id}/join', [Kit::class, 'hostJoin'])->where('id', $id);
        Route::post('sessions/{id}/observe', [Kit::class, 'hostObserve'])->where('id', $id);
        Route::get('contacts', [Kit::class, 'contacts']);
        Route::get('recordings', [Kit::class, 'recordings']);
        Route::post('webhook-test', [Kit::class, 'webhookTest']);
        Route::get('conference', [Kit::class, 'conference']);
        Route::post('conference', [Kit::class, 'saveConference']);
        Route::post('conference/reset', [Kit::class, 'resetConference']);
        Route::any('{any}', [Kit::class, 'notFound'])->where('any', '.*');
    });

    Route::any('{any}', [Kit::class, 'notFound'])->where('any', '.*');
});

Route::post('webhooks/meethour', WebhookController::class);
Route::post('webhooks/stripe', [WebhookController::class, 'stripe']);
