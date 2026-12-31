<script setup>
// The embedded Meet Hour meeting for a join answer (lib/meeting.js has the options). readyToClose (the meeting ended or
// the person left) emits "leave"; a script that cannot load emits "problem". Leaving the page closes the meeting.
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { embedOptions, loadExternalApi } from '../lib/meeting.js';

const props = defineProps({ join: { type: Object, required: true } });
const emit = defineEmits(['leave', 'problem']);
const parent = ref(null);
let meeting = null;
let closed = false;

onMounted(async () => {
  try {
    const MeetHourExternalAPI = await loadExternalApi(props.join);
    if (closed) return;
    meeting = new MeetHourExternalAPI(props.join.domain, embedOptions(props.join, parent.value));
    parent.value.style.height = '100%';
    parent.value.style.width = '100%';
    // A block iframe: an inline one sits on the text baseline and would stick out below the rounded frame.
    const frame = parent.value.querySelector('iframe');
    if (frame) frame.style.display = 'block';
    meeting.on?.('readyToClose', () => emit('leave'));
  } catch (e) {
    emit('problem', e);
  }
});

onBeforeUnmount(() => {
  closed = true;
  try { meeting?.dispose?.(); } catch (e) { /* already closed */ }
});
</script>

<template>
  <div class="meeting" data-testid="meeting"><div ref="parent"></div></div>
</template>
