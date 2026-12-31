// The embedded Meet Hour meeting, with the official Angular SDK (angular-meethour). Rendered only in the browser: the
// pages show it after the join answer arrives.
import { Component, OnDestroy, computed, input, output } from '@angular/core';
import { MeetHourMeeting } from 'angular-meethour';
import type { Join } from '../../shared/types';

@Component({
  selector: 'div[kit-meeting]',
  imports: [MeetHourMeeting],
  host: { class: 'meeting', 'data-testid': 'meeting' },
  template: `
    <meet-hour-meeting
      style="display: block; width: 100%; height: 100%"
      [domain]="join().domain"
      [apiBaseURL]="apiHost()"
      [apiKey]="join().apiKey"
      [release]="release()"
      [roomName]="join().meetingId"
      [jwt]="join().jwt"
      [pcode]="join().passcode"
      [userInfo]="{ displayName: join().displayName, email: '' }"
      [configOverwrite]="configOverwrite()"
      [interfaceConfigOverwrite]="interfaceConfigOverwrite()"
      [getIFrameRef]="frame"
      [onApiReady]="ready"
      [onReadyToClose]="close"
    />
  `,
})
export class Meeting implements OnDestroy {
  readonly join = input.required<Join>();
  readonly leave = output<void>();
  private api: { dispose?: () => void } | null = null;

  protected readonly apiHost = computed(() => this.join().apiBase.replace(/^https?:\/\//, '').replace(/\/$/, ''));
  protected readonly release = computed(() => this.join().scriptUrl?.match(/\/libs\/([^/]+)\//)?.[1]);
  // The token already carries the kit's Conference UI / Config Settings; the same values here cover the embed.
  protected readonly configOverwrite = computed(() => ({ disableInviteFunctions: true, ...(this.join().conference?.config ?? {}), toolbarButtons: this.join().conference?.toolbar }));
  protected readonly interfaceConfigOverwrite = computed(() => ({ DISABLE_TOURS: true, TOOLBAR_BUTTONS: this.join().conference?.toolbar }));

  protected readonly frame = (node: HTMLElement) => {
    node.style.height = '100%';
    node.style.width = '100%';
    // A block iframe: an inline one sits on the text baseline and would stick out below the rounded frame.
    const iframe = node.querySelector('iframe');
    if (iframe) iframe.style.display = 'block';
  };
  protected readonly ready = (api: { dispose?: () => void }) => { this.api = api; };
  protected readonly close = () => this.leave.emit();

  ngOnDestroy() {
    try { this.api?.dispose?.(); } catch { /* already closed */ }
  }
}
