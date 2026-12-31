<?php

declare(strict_types=1);

namespace App\EventSubscriber;

use App\Controller\ApiController;
use App\Kit\Kit;
use App\Kit\KitError;
use App\Kit\MeetHourError;
use App\Twig\PageRenderer;
use Psr\Log\LoggerInterface;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Event\ExceptionEvent;
use Symfony\Component\HttpKernel\Exception\MethodNotAllowedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use Symfony\Component\HttpKernel\KernelEvents;
use Throwable;

/**
 * Errors as the contract wants them: the kit API answers { error: "<code>", message } (KitError, Meet Hour errors,
 * 404 not_found for unknown routes, 500 server for bugs); pages answer the themed "not found" page or a plain
 * "Something went wrong".
 */
final class KitExceptionSubscriber implements EventSubscriberInterface
{
    public function __construct(private readonly Kit $kit, private readonly PageRenderer $pages, private readonly LoggerInterface $logger) {}

    public static function getSubscribedEvents(): array
    {
        return [KernelEvents::EXCEPTION => ['onException', 10]]; // before Symfony's own error page
    }

    public function onException(ExceptionEvent $event): void
    {
        $e = $event->getThrowable();
        $path = $event->getRequest()->getPathInfo();
        $api = $path === '/api' || str_starts_with($path, '/api/');
        $event->setResponse($this->answer($e, $api));
    }

    private function answer(Throwable $e, bool $api): Response
    {
        try {
            if ($e instanceof KitError) {
                return ApiController::answer($e->body(), $e->status);
            }
            if ($e instanceof MeetHourError) {
                // One line instead of a stack trace: these are answers from Meet Hour, not bugs in the kit.
                $this->logger->warning('Meet Hour: '.$e->getMessage().' (HTTP '.$e->status.($e->reason !== null ? ', code '.$e->reason : '').')');
                [$status, $body] = $e->answer($this->kit->mode(), (string) ($this->kit->useCase()['plan'] ?? 'developer'));

                return ApiController::answer($body, $status);
            }
            if ($e instanceof NotFoundHttpException || $e instanceof MethodNotAllowedHttpException) {
                return $api ? ApiController::answer(['error' => 'not_found', 'message' => 'No such kit API route.'], 404) : $this->pages->notFound();
            }
        } catch (Throwable $inner) {
            $e = $inner; // the error answer itself failed (the catalog is missing, say): a plain one below
        }
        $this->logger->error($e::class.': '.$e->getMessage().' at '.$e->getFile().':'.$e->getLine());

        return $api ? ApiController::answer(['error' => 'server', 'message' => 'Something went wrong. Please try again.'], 500) : PageRenderer::error();
    }
}
