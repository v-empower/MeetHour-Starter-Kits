<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Exceptions\KitError;
use App\Libraries\Json;
use CodeIgniter\HTTP\ResponseInterface;
use Throwable;

/**
 * The webhook receivers. Each checks the signature over the raw request body before anything is stored:
 *  - POST /api/webhooks/meethour: X-Signature = hex HMAC-SHA256 with MEETHOUR_WEBHOOK_SECRET (401 when wrong);
 *  - POST /api/webhooks/stripe: Stripe-Signature "t=<unix>,v1=<hex>" with STRIPE_WEBHOOK_SECRET (400 when wrong).
 */
class Webhooks extends BaseController
{
    public function meethour(): ResponseInterface
    {
        return $this->handle(fn () => service('kit')->receiveWebhook((string) $this->request->getBody(), $this->header('X-Signature')));
    }

    public function stripe(): ResponseInterface
    {
        return $this->handle(fn () => service('kit')->receiveStripeWebhook((string) $this->request->getBody(), $this->header('Stripe-Signature')));
    }

    private function handle(callable $receive): ResponseInterface
    {
        try {
            return Json::response($receive());
        } catch (KitError $e) {
            return $e->getResponse();
        } catch (Throwable $e) {
            log_message('error', $e::class . ': ' . $e->getMessage() . ' at ' . $e->getFile() . ':' . $e->getLine());

            return Json::error('server', 'Something went wrong. Please try again.', 500);
        }
    }

    private function header(string $name): ?string
    {
        $value = $this->request->getHeaderLine($name);

        return $value === '' ? null : $value;
    }
}
