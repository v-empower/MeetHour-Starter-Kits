<?php
// The guest's meeting: public/js/visit.js asks the kit API for a join token and embeds the Meet Hour meeting (or
// shows the payment step while a paid booking is unpaid). Use cases that sell show the shop under the meeting.
/** @var array $page @var ?array $shop */

use App\View;

?>
<div class="page"><div class="wrap">
    <div id="visit"><p class="muted">Getting your <?= e($page['vars']['noun']) ?> ready…</p></div>
    <?php if ($shop): ?>
        <?= View::render('partials/shop', ['shop' => $shop, 'compact' => true]) ?>
    <?php endif ?>
</div></div>
