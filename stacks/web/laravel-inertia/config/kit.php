<?php

// The kit's settings (contract/kit-api.md › Environment). They come from the process environment (docker compose
// passes the kit folder's .env), this app's own .env, or the kit folder's .env one level up (see bootstrap/app.php).
// Empty values fall back to the defaults in app/Support/Kit.php.

return [

    // kit.config.json overrides: any of the 22 themes (or "my-brand") and any use case of kit/catalog.json.
    'theme' => env('KIT_THEME'),
    'use_case' => env('KIT_USE_CASE'),
    'app_name' => env('KIT_APP_NAME'),

    // KIT_THEME=my-brand: the customer's own brand (the Studio writes these). Texts and photo come from the corporate
    // theme; kit.config.json "brand" fills what is empty here.
    'brand' => [
        'name' => env('KIT_BRAND_NAME'),
        'primary' => env('KIT_BRAND_PRIMARY'),
        'accent' => env('KIT_BRAND_ACCENT'),
        'logo_url' => env('KIT_BRAND_LOGO_URL'),
    ],

    // Bookable times and the join window are in this time zone.
    'timezone' => env('KIT_TIMEZONE'),
    'join_early_minutes' => env('KIT_JOIN_EARLY_MINUTES'),

    // Absolute links (the theme photo in /api/kit/config). Empty: the address the request came in on.
    'public_url' => env('KIT_PUBLIC_URL'),

    // Code the host types to open the host dashboard ("demo" in demo mode when empty; required in live mode).
    'host_access_code' => env('HOST_ACCESS_CODE'),

    // Paid bookings (paid sessions, marketplace): the price in minor units (cents) and its currency. Empty: the use
    // case's own price. Products (live shopping, fundraising) come from kit.config.json "products" or the use case.
    'price' => env('KIT_PRICE'),
    'currency' => env('KIT_CURRENCY'),

    // Stripe Checkout on the kit owner's own Stripe account (test keys work). Empty secret key: test payments, nothing
    // is charged. The webhook secret checks POST /api/webhooks/stripe (Stripe-Signature).
    'stripe' => [
        'secret_key' => env('STRIPE_SECRET_KEY'),
        'webhook_secret' => env('STRIPE_WEBHOOK_SECRET'),
    ],

    'meethour' => [
        // All four set: live mode (meetings on that Meet Hour account). Any empty: demo mode.
        'client_id' => env('MEETHOUR_CLIENT_ID'),
        'client_secret' => env('MEETHOUR_CLIENT_SECRET'),
        'username' => env('MEETHOUR_USERNAME'),
        'password' => env('MEETHOUR_PASSWORD'),
        'api_key' => env('MEETHOUR_API_KEY'),
        'webhook_secret' => env('MEETHOUR_WEBHOOK_SECRET'),
        'api_base' => env('MEETHOUR_API_BASE'),
        'conference_domain' => env('MEETHOUR_CONFERENCE_DOMAIN'),
        'sdk_release' => env('MEETHOUR_SDK_RELEASE'),
        'demo_token_url' => env('MEETHOUR_DEMO_TOKEN_URL'),
    ],

    // Where the theme catalog and the kit's choices are (written by scripts/create-kit.mjs).
    'catalog_path' => base_path('kit/catalog.json'),
    'config_path' => base_path('kit.config.json'),

];
