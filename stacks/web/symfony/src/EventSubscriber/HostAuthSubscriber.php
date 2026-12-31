<?php

declare(strict_types=1);

namespace App\EventSubscriber;

use App\Kit\KitError;
use App\Kit\KitService;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;
use Symfony\Component\HttpKernel\Event\RequestEvent;
use Symfony\Component\HttpKernel\KernelEvents;

/**
 * Host endpoints (/api/kit/host/*, sign-in and sign-out aside) need the host code first: the kit_host cookie (web) or
 * X-Host-Code (mobile), else 401 { error: "host_auth" }. Runs before routing, so an unknown host path answers 401 too
 * until the host has signed in.
 */
final class HostAuthSubscriber implements EventSubscriberInterface
{
    private const OPEN = ['/api/kit/host/login', '/api/kit/host/logout'];

    public function __construct(private readonly KitService $kit) {}

    public static function getSubscribedEvents(): array
    {
        return [KernelEvents::REQUEST => ['onRequest', 40]]; // the router listens at 32
    }

    public function onRequest(RequestEvent $event): void
    {
        $request = $event->getRequest();
        $path = rtrim($request->getPathInfo(), '/');
        if (! $event->isMainRequest() || ! str_starts_with($path.'/', '/api/kit/host/') || in_array($path, self::OPEN, true)) {
            return;
        }
        $code = $request->headers->get('X-Host-Code');
        $cookie = $request->cookies->get('kit_host');
        if (! $this->kit->hostAllowed($code === '' ? null : $code, is_string($cookie) && $cookie !== '' ? $cookie : null)) {
            throw new KitError('host_auth', 'Sign in with the host code.', 401);
        }
    }
}
