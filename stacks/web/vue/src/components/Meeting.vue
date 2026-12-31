<script setup lang="ts">
// The embedded Meet Hour meeting, with the Meet Hour External API script (join.scriptUrl). The join token already
// carries the kit's Conference UI / Config Settings; the same values here cover the embed. readyToClose (the meeting
// ended or the person left) emits leave.
import { onBeforeUnmount, onMounted, ref } from 'vue';
import type { Join } from '../kit';
import { loadExternalApi, type MeetHourApi } from '../external-api';

const props = defineProps<{ join: Join }>();
const emit = defineEmits<{ leave: []; problem: [message: string] }>();
const parent = ref<HTMLDivElement | null>(null);
let meeting: MeetHourApi | null = null;
let gone = false;

onMounted(async () => {
  try {
    const MeetHourExternalAPI = await loadExternalApi(props.join);
    const node = parent.value;
    if (gone || !node) return;
    const { join } = props;
    const conference = join.conference ?? { toolbar: [], config: {} };
    meeting = new MeetHourExternalAPI(join.domain, {
      roomName: join.meetingId,
      jwt: join.jwt,
      pcode: join.passcode,
      apiKey: join.apiKey,
      parentNode: node,
      userInfo: { displayName: join.displayName },
      configOverwrite: { disableInviteFunctions: true, ...(conference.config ?? {}), toolbarButtons: conference.toolbar },
      interfaceConfigOverwrite: { DISABLE_TOURS: true, TOOLBAR_BUTTONS: conference.toolbar },
    });
    node.style.height = '100%';
    node.style.width = '100%';
    // A block iframe: an inline one sits on the text baseline and would stick out below the rounded frame.
    const frame = node.querySelector('iframe');
    if (frame) frame.style.display = 'block';
    meeting.on('readyToClose', () => emit('leave'));
  } catch (e) {
    if (!gone) emit('problem', (e as Error).message);
  }
});

onBeforeUnmount(() => {
  gone = true;
  try { meeting?.dispose(); } catch { /* already closed */ }
});
</script>

<template>
  <div class="meeting" data-testid="meeting"><div ref="parent" /></div>
</template>
