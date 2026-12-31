<?php

namespace Config;

use CodeIgniter\Database\Config;

/**
 * Database configuration: the kit keeps its data in one SQLite file (writable/data/kit.sqlite, or KIT_DB_PATH) through
 * CodeIgniter's SQLite3 driver. The tables come from app/Database/Migrations (php spark migrate). Swap in MySQLi or
 * Postgre here when the kit grows; App\Models\KitStore is the only class that talks to the database.
 */
class Database extends Config
{
    /**
     * The directory that holds the Migrations and Seeds directories.
     */
    public string $filesPath = APPPATH . 'Database' . DIRECTORY_SEPARATOR;

    /**
     * Lets you choose which connection group to use if no other is specified.
     */
    public string $defaultGroup = 'default';

    /**
     * The kit's own data.
     *
     * @var array<string, mixed>
     */
    public array $default = [
        'database'    => WRITEPATH . 'data' . DIRECTORY_SEPARATOR . 'kit.sqlite',
        'DBDriver'    => 'SQLite3',
        'DBPrefix'    => '',
        'DBDebug'     => true,
        'swapPre'     => '',
        'failover'    => [],
        'foreignKeys' => true,
        // Wait up to 10 s for another request's write (the waiting room and host dashboard poll).
        'busyTimeout' => 10000,
        'synchronous' => null,
        'dateFormat'  => [
            'date'     => 'Y-m-d',
            'datetime' => 'Y-m-d H:i:s',
            'time'     => 'H:i:s',
        ],
    ];

    /**
     * The tests: a fresh in-memory database (tests/_support/KitTestCase migrates it for every test).
     *
     * @var array<string, mixed>
     */
    public array $tests = [
        'database'    => ':memory:',
        'DBDriver'    => 'SQLite3',
        'DBPrefix'    => '',
        'DBDebug'     => true,
        'swapPre'     => '',
        'failover'    => [],
        'foreignKeys' => true,
        'busyTimeout' => 1000,
        'synchronous' => null,
        'dateFormat'  => [
            'date'     => 'Y-m-d',
            'datetime' => 'Y-m-d H:i:s',
            'time'     => 'H:i:s',
        ],
    ];

    public function __construct()
    {
        parent::__construct();

        // KIT_DB_PATH: another SQLite file (an absolute path).
        $path = getenv('KIT_DB_PATH');
        if (is_string($path) && $path !== '') {
            $this->default['database'] = $path;
        }

        // Ensure that we always set the database group to 'tests' if
        // we are currently running an automated test suite, so that
        // we don't overwrite live data on accident.
        if (ENVIRONMENT === 'testing') {
            $this->defaultGroup = 'tests';
        }
    }
}
