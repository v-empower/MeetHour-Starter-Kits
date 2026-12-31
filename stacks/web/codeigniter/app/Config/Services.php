<?php

namespace Config;

use App\Libraries\Http\CurlHttp;
use App\Libraries\Http\HttpClient;
use App\Libraries\KitService;
use App\Libraries\MeetHour;
use App\Libraries\Stripe;
use CodeIgniter\Config\BaseService;

/**
 * Services Configuration file.
 *
 * Services are simply other classes/libraries that the system uses
 * to do its job. This is used by CodeIgniter to allow the core of the
 * framework to be swapped out easily without affecting the usage within
 * the rest of your application.
 *
 * The kit adds two: kitHttp (outgoing HTTP to Meet Hour, Stripe and the kit's own webhook receiver; the tests
 * replace it with a fake through Services::injectMock('kitHttp', ...)) and kit (the kit API's logic).
 */
class Services extends BaseService
{
    /**
     * Outgoing HTTP: CodeIgniter's CURLRequest behind a small interface.
     */
    public static function kitHttp(bool $getShared = true): HttpClient
    {
        if ($getShared) {
            return static::getSharedInstance('kitHttp');
        }

        return new CurlHttp();
    }

    /**
     * The kit API's logic (slots, bookings, joining, payments, host dashboard, webhooks) with the Meet Hour and Stripe
     * clients. A new one per call: it keeps no state of its own.
     */
    public static function kit(): KitService
    {
        $http = static::kitHttp();

        return new KitService(new MeetHour($http), new Stripe($http), $http);
    }
}
