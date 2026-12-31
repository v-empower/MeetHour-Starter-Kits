<script setup>
// Today: who is waiting (admit, join, observe), the upcoming sessions (start as host, "Scheduled on Meet Hour" in live
// mode, paid / unpaid badges, Observe silently), and how guests get in (share /book) or a new class / webinar.
import { inject } from 'vue';
import { Link, router } from '@inertiajs/vue3';
import AddSessionForm from './AddSessionForm.vue';
import { api, formatTime } from '../../lib/kit.js';

defineProps({ data: { type: Object, required: true } });
const { p, f, kit, act } = inject('host');
const canAdd = p.flow === 'group' || p.flow === 'webinar';
const goToSession = (id) => router.visit(`/host/session/${id}`);
const observe = (id) => router.visit(`/host/session/${id}/observe`);
const admit = (id) => act(() => api(`/api/kit/host/bookings/${id}/admit`, { method: 'POST' }));

/** "Paid" / "Not paid yet" for one booking, "Paid 2" / "Not paid yet 1" for a session's bookings (paid use cases). */
function paymentBadges(bookings) {
  if (!p.paidBookings || !p.pay || !bookings.length) return [];
  const paid = bookings.filter((b) => b.paymentStatus === 'paid').length;
  const unpaid = bookings.filter((b) => b.paymentStatus === 'unpaid').length;
  const n = (count) => (bookings.length > 1 ? ` ${count}` : '');
  return [paid ? { cls: 'badge live', text: `${p.pay.paid}${n(paid)}` } : null, unpaid ? { cls: 'badge wait', text: `${p.pay.unpaid}${n(unpaid)}` } : null].filter(Boolean);
}
</script>

<template>
  <div class="layout-2">
    <div class="list">
      <section v-if="p.admit || data.waiting.length" class="card" aria-labelledby="waiting-title">
        <h2 id="waiting-title" style="font-size: 20px">{{ f(p.copy.waiting) }} <span class="badge wait">{{ data.waiting.length }}</span></h2>
        <p v-if="data.waiting.length === 0" class="muted">Nobody is waiting.</p>
        <div v-else class="list">
          <div v-for="{ booking, session } in data.waiting" :key="booking.id" class="row">
            <span class="who"><strong>{{ booking.name }}</strong><span class="muted">{{ session.title }} · {{ formatTime(session.startsAt, kit.timezone) }}</span></span>
            <span style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center">
              <span v-for="b in paymentBadges([booking])" :key="b.cls" :class="b.cls">{{ b.text }}</span>
              <button class="btn small" type="button" @click="admit(booking.id)">{{ f(p.copy.admit) }}</button>
              <button class="btn ghost small" type="button" @click="goToSession(session.id)">{{ f(p.copy.join) }}</button>
              <button v-if="p.observer" class="btn ghost small" type="button" :data-observe="session.id" @click="observe(session.id)">{{ p.observer.button }}</button>
            </span>
          </div>
        </div>
      </section>
      <section class="card" aria-labelledby="upcoming-title">
        <h2 id="upcoming-title" style="font-size: 20px">{{ f(p.copy.upcoming) }}</h2>
        <p v-if="p.observer" class="muted" style="margin-top: -4px; font-size: 14px">{{ p.observer.button }}: {{ p.observer.hint }}</p>
        <p v-if="data.upcoming.length === 0" class="muted">{{ f(p.copy.empty) }}</p>
        <div v-else class="list">
          <div v-for="{ session, bookings } in data.upcoming" :key="session.id" class="row">
            <span class="who">
              <strong>{{ session.title }}</strong>
              <span class="muted">{{ formatTime(session.startsAt, kit.timezone) }} · {{ session.durationMin }} min · {{ bookings.length ? bookings.map((b) => b.name).join(', ') : `No ${p.guestLabel.toLowerCase()}s yet` }}</span>
            </span>
            <span style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap">
              <span v-if="session.status === 'live'" class="badge live">Live</span>
              <span v-if="data.mode === 'live' && session.hasMeeting" class="badge">{{ f(p.scheduledLabel) }}</span>
              <span v-for="b in paymentBadges(bookings)" :key="b.cls" :class="b.cls">{{ b.text }}</span>
              <button class="btn small" type="button" @click="goToSession(session.id)">{{ f(p.copy.join) }}</button>
              <button v-if="p.observer" class="btn ghost small" type="button" :data-observe="session.id" @click="observe(session.id)">{{ p.observer.button }}</button>
            </span>
          </div>
        </div>
      </section>
    </div>
    <AddSessionForm v-if="canAdd" />
    <aside v-else class="card">
      <h2 style="font-size: 20px">Share your booking page</h2>
      <p class="muted">{{ p.guestLabel }}s book on <Link href="/book">/book</Link>. You see them here as soon as they book{{ p.admit ? ' or check in' : '' }}.</p>
    </aside>
  </div>
</template>
