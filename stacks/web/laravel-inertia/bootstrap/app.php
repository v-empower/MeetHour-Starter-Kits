<?php

use App\Exceptions\KitError;
use App\Exceptions\MeetHourError;
use App\Http\Middleware\EnsureHost;
use App\Http\Middleware\HandleInertiaRequests;
use App\Support\KitEnv;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Exceptions\ThrottleRequestsException;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Symfony\Component\HttpKernel\Exception\MethodNotAllowedHttpException;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

$app = Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        // The kit API (/api/kit/*) and the webhook receiver are JSON endpoints for the pages, the mobile app and
        // Meet Hour: no CSRF token. The host cookie (kit_host) is read exactly as the kit API set it.
        $middleware->validateCsrfTokens(except: ['api/kit/*', 'api/webhooks/*']);
        $middleware->encryptCookies(except: ['kit_host', 'kit-scheme']);
        $middleware->alias(['kit.host' => EnsureHost::class]);
        // The pages (routes/web.php) are Inertia pages: resources/views/app.blade.php + resources/js/pages/*.vue.
        $middleware->web(append: [HandleInertiaRequests::class]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        // KitError and MeetHourError answer with { error, message } themselves (app/Exceptions). Anything else under
        // /api answers in the same shape.
        $exceptions->dontReport([KitError::class]);
        $exceptions->render(function (Throwable $e, Request $request) {
            if (! $request->is('api/*') || $e instanceof KitError || $e instanceof MeetHourError) {
                return null;
            }
            $headers = ['Cache-Control' => 'no-store'];
            if ($e instanceof NotFoundHttpException || $e instanceof MethodNotAllowedHttpException) {
                return response()->json(['error' => 'not_found', 'message' => 'No such kit API route.'], 404, $headers);
            }
            if ($e instanceof ThrottleRequestsException) {
                return response()->json(['error' => 'too_many', 'message' => 'Too many tries. Please wait a minute and try again.'], 429, $headers + $e->getHeaders());
            }
            if ($e instanceof HttpExceptionInterface) {
                return response()->json(['error' => 'http', 'message' => $e->getMessage() ?: 'The request could not be handled.'], $e->getStatusCode(), $headers + $e->getHeaders());
            }

            return response()->json(['error' => 'server', 'message' => 'Something went wrong. Please try again.'], 500, $headers);
        });
        // An unknown page is the kit's own "not found" page (resources/js/pages/NotFound.vue), in the theme.
        $exceptions->respond(function (Response $response, Throwable $e, Request $request) {
            if ($response->getStatusCode() !== 404 || $request->is('api/*') || $request->expectsJson()) {
                return $response;
            }

            return Inertia::render('NotFound', ['title' => 'Not found'])->toResponse($request)->setStatusCode(404);
        });
    })->create();

// A kit keeps its settings (Meet Hour keys, host code, KIT_THEME, KIT_BRAND_* ...) in the kit folder's .env, next to
// docker-compose.yml. docker compose passes them as environment variables; without Docker they are read from there
// too, the way docker compose reads them (app/Support/KitEnv.php). Values already set (the environment, this app's
// own .env) win.
$app->afterLoadingEnvironment(function () use ($app) {
    $kitFolder = dirname($app->basePath());
    if (! $app->configurationIsCached() && is_file($kitFolder.DIRECTORY_SEPARATOR.'docker-compose.yml')) {
        KitEnv::load($kitFolder.DIRECTORY_SEPARATOR.'.env');
    }
});

return $app;
