<script setup lang="ts">
// Booking: free times (one-to-one), a timetable (classes), registration (webinars) or the queue (support).
// public/js/book.js loads the times or sessions and sends the booking.
const kit = await useKit();
const u = kit.useCase;
const f = kitFill(kit);
const flow = u.flow;
const copy = u.copy.book;
const heading = f(flow === 'queue' ? u.copy.cta : copy.title);
const picker = ['one_to_one', 'group', 'webinar'].includes(flow);
useKitPage({ title: 'Book', data: bookData(kit), scripts: ['js/book.js'] });
</script>

<template>
  <div class="page"><div class="wrap">
    <div class="page-head"><div><h1>{{ heading }}</h1><p class="muted" style="margin: 8px 0 0">{{ f(copy.intro ?? '') }}</p></div></div>
    <form id="book-form" :class="picker ? 'layout-2' : ''" novalidate>
      <section v-if="flow === 'one_to_one'" class="card" aria-labelledby="slots-title">
        <h2 id="slots-title" style="font-size: 20px">{{ f(copy.slots ?? '') }}</h2>
        <div class="days" role="group" aria-label="Day" data-days />
        <div data-slots><p class="muted">Loading…</p></div>
        <p class="muted" style="margin-top: 12px; font-size: 14px">Times in {{ kit.timezone }}.</p>
      </section>
      <section v-else-if="flow === 'group' || flow === 'webinar'" class="card" aria-labelledby="sessions-title">
        <h2 id="sessions-title" style="font-size: 20px">{{ f(u.session.nounPlural) }}</h2>
        <div data-sessions><p class="muted">Loading…</p></div>
      </section>
      <section class="card" aria-label="Your details" data-details v-bind="picker ? {} : { style: 'max-width: 560px' }">
        <div class="field"><label for="name">{{ f(copy.name ?? 'Your name') }}</label><input id="name" class="input" name="name" autocomplete="name" required maxlength="60"></div>
        <div class="field"><label for="email">{{ f(copy.email ?? 'E-mail') }}</label><input id="email" class="input" name="email" type="email" autocomplete="email" :required="flow !== 'queue'"></div>
        <div v-if="copy.notes" class="field"><label for="notes">{{ f(copy.notes) }}</label><textarea id="notes" class="input" name="notes" maxlength="500" /></div>
        <button class="btn" type="submit" style="width: 100%">{{ f(copy.submit ?? 'Book') }}</button>
      </section>
    </form>
  </div></div>
</template>
