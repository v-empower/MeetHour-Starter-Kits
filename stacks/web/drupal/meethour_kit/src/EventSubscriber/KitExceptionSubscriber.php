<?php

declare(strict_types=1);

namespace Drupal\meethour_kit\EventSubscriber;

use Drupal\meethour_kit\Access\HostAccessCheck;
use Drupal\meethour_kit\Controller\KitControllerBase;
use Drupal\meethour_kit\Kit\Kit;
use Drupal\meethour_kit\Kit\KitError;
use Drupal\meethour_kit\Kit\KitService;
use Drupal\meethour_kit\Kit\MeetHourError;
use Psr\Log\LoggerInterface;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Event\ExceptionEvent;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\MethodNotAllowedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use Symfony\Component\HttpKernel\KernelEvents;

/**
 * Errors as the contract wants them: the kit API answers { error: "<code>", message }.
 *
 * KitError and Meet Hour errors (anywhere), and under /api/: 401 host_auth for host paths without the host code
 * (unknown ones too, so they reveal nothing), 404 not_found for unknown routes, 500 server for bugs. Other paths keep
 * Drupal's own error handling.
 */
final class KitExceptionSubscriber implements EventSubscriberInterface {

  public function __construct(
    private readonly Kit $kit,
    private readonly KitService $service,
    #[Autowire(service: 'logger.channel.meethour_kit')]
    private readonly LoggerInterface $logger,
  ) {}

  /**
   * {@inheritdoc}
   */
  public static function getSubscribedEvents(): array {
    // Before Drupal's own exception subscribers (logging at 50, fast 404 pages at 200).
    return [KernelEvents::EXCEPTION => ['onException', 250]];
  }

  /**
   * Answer kit errors and kit API failures as JSON.
   */
  public function onException(ExceptionEvent $event): void {
    $e = $event->getThrowable();
    $path = $event->getRequest()->getPathInfo();
    $api = $path === '/api' || str_starts_with($path, '/api/');
    $response = $this->answer($e, $api, $path, $event->getRequest());
    if ($response !== NULL) {
      $event->setResponse($response);
    }
  }

  /**
   * The answer for an error, or NULL to leave it to Drupal.
   */
  private function answer(\Throwable $e, bool $api, string $path, Request $request): ?Response {
    try {
      if ($e instanceof KitError) {
        return KitControllerBase::answer($e->body(), $e->status);
      }
      if ($e instanceof MeetHourError) {
        // One line instead of a stack trace: these are answers from Meet Hour, not bugs in the kit.
        $this->logger->warning('Meet Hour: @message (HTTP @status, code @code)', ['@message' => $e->getMessage(), '@status' => $e->status, '@code' => (string) ($e->reason ?? '-')]);
        [$status, $body] = $e->answer($this->kit->mode(), (string) ($this->kit->useCase()['plan'] ?? 'developer'));

        return KitControllerBase::answer($body, $status);
      }
      if (!$api) {
        return NULL;
      }
      $notFound = $e instanceof NotFoundHttpException || $e instanceof MethodNotAllowedHttpException;
      $hostPath = str_starts_with($path, '/api/kit/host/');
      if ($hostPath && ($e instanceof AccessDeniedHttpException || ($notFound && !HostAccessCheck::signedIn($this->service, $request)))) {
        return KitControllerBase::answer(['error' => 'host_auth', 'message' => 'Sign in with the host code.'], 401);
      }
      if ($notFound) {
        return KitControllerBase::answer(['error' => 'not_found', 'message' => 'No such kit API route.'], 404);
      }
    }
    catch (\Throwable $inner) {
      // The error answer itself failed (the catalog is missing, say): a plain one below.
      $e = $inner;
    }
    $this->logger->error('@class: @message at @file:@line', ['@class' => $e::class, '@message' => $e->getMessage(), '@file' => $e->getFile(), '@line' => $e->getLine()]);

    return $api ? KitControllerBase::answer(['error' => 'server', 'message' => 'Something went wrong. Please try again.'], 500) : NULL;
  }

}
