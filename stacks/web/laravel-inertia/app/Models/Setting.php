<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * Small key/value store for the kit: "seeded" (when the demo data was added) and "conference" (the host's Meeting
 * settings). Values are JSON.
 */
class Setting extends Model
{
    protected $table = 'settings';

    protected $primaryKey = 'key';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    protected $guarded = [];

    public static function read(string $key, mixed $default = null): mixed
    {
        $row = static::query()->find($key);

        return $row ? json_decode((string) $row->value, true) : $default;
    }

    public static function write(string $key, mixed $value): void
    {
        static::query()->updateOrInsert(['key' => $key], ['value' => json_encode($value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)]);
    }

    public static function forget(string $key): void
    {
        static::query()->whereKey($key)->delete();
    }
}
