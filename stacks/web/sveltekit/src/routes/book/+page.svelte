<!--
  Booking: free times (one-to-one), a timetable (classes), registration (webinars) or the queue (support).
  static/js/book.js loads the times or sessions and sends the booking.
-->
<script lang="ts">
  import Scripts from '$lib/components/Scripts.svelte';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
  const picker = $derived(['one_to_one', 'group', 'webinar'].includes(data.flow));
</script>

<svelte:head><title>{data.title} · {data.appName}</title></svelte:head>

<div class="page"><div class="wrap">
  <div class="page-head"><div><h1>{data.heading}</h1><p class="muted" style="margin: 8px 0 0">{data.intro}</p></div></div>
  <form id="book-form" class={picker ? 'layout-2' : ''} novalidate>
    {#if data.flow === 'one_to_one'}
      <section class="card" aria-labelledby="slots-title">
        <h2 id="slots-title" style="font-size: 20px">{data.labels.slots}</h2>
        <div class="days" role="group" aria-label="Day" data-days></div>
        <div data-slots><p class="muted">Loading…</p></div>
        <p class="muted" style="margin-top: 12px; font-size: 14px">Times in {data.timezone}.</p>
      </section>
    {:else if data.flow === 'group' || data.flow === 'webinar'}
      <section class="card" aria-labelledby="sessions-title">
        <h2 id="sessions-title" style="font-size: 20px">{data.labels.sessions}</h2>
        <div data-sessions><p class="muted">Loading…</p></div>
      </section>
    {/if}
    <section class="card" aria-label="Your details" data-details style={picker ? undefined : 'max-width: 560px'}>
      <div class="field"><label for="name">{data.labels.name}</label><input class="input" id="name" name="name" autocomplete="name" required maxlength="60" /></div>
      <div class="field"><label for="email">{data.labels.email}</label><input class="input" id="email" name="email" type="email" autocomplete="email" required={data.flow !== 'queue'} /></div>
      {#if data.labels.notes}
        <div class="field"><label for="notes">{data.labels.notes}</label><textarea class="input" id="notes" name="notes" maxlength="500"></textarea></div>
      {/if}
      <button class="btn" type="submit" style="width: 100%">{data.labels.submit}</button>
    </section>
  </form>
</div></div>

<Scripts page={data.page} scripts={data.scripts} />
