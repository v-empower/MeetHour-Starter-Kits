<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * A webhook received from Meet Hour (contract: WebhookEvent), stored after its signature was checked.
 *
 * @property int $seq
 * @property string $event_id
 * @property string $type
 * @property string $meeting_id
 * @property string $received_at
 * @property bool $verified
 * @property string|null $data JSON
 */
class WebhookEvent extends Model
{
    protected $table = 'webhook_events';

    protected $primaryKey = 'seq';

    public $timestamps = false;

    protected $guarded = [];

    protected $casts = ['verified' => 'boolean'];

    public function toPublic(): array
    {
        $data = $this->data === null ? null : json_decode((string) $this->data);

        return [
            'id' => $this->event_id,
            'type' => $this->type,
            'meetingId' => $this->meeting_id,
            'receivedAt' => $this->received_at,
            'verified' => $this->verified,
            'data' => $data,
        ];
    }
}
