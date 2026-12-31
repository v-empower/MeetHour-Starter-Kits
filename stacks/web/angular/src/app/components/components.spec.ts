import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { MeetHourMeeting } from 'angular-meethour';
import type { Join } from '../../shared/types';
import { Icon } from './icon';
import { JoinProblem } from './join-problem';
import { Meeting } from './meeting';
import { ThemeToggle } from './theme-toggle';
import { provideKit } from '../../testing/kit-context';

@Component({ imports: [Icon, ThemeToggle], template: '<span kit-icon name="heart"></span><span kit-icon name="nope" [size]="20"></span><button kit-theme-toggle></button>' })
class IconHost {}

@Component({ imports: [Meeting], template: '<div kit-meeting [join]="join" (leave)="left.set(true)"></div>' })
class MeetingHost {
  join: Join = {
    domain: 'meethour.io', meetingId: 'MHR1', jwt: 'jwt', passcode: 'pc', apiKey: 'key', displayName: 'Jordan', role: 'guest', demo: true,
    apiBase: 'https://api.meethour.io', scriptUrl: 'https://api.meethour.io/libs/v2.4.6/external_api.min.js',
    conference: { toolbar: ['microphone', 'hangup'], config: { prejoinPageEnabled: false }, featureFlags: {} },
  };
  left = signal(false);
}

describe('components', () => {
  it('Icon: a Feather SVG in an inline-flex span, a circle for unknown names', () => {
    TestBed.configureTestingModule({ imports: [IconHost], providers: [provideKit()] });
    const fixture = TestBed.createComponent(IconHost);
    fixture.detectChanges();
    const icons = fixture.nativeElement.querySelectorAll('span[kit-icon]');
    expect(icons[0].getAttribute('style')).toContain('display: inline-flex');
    expect(icons[0].querySelector('svg').getAttribute('class')).toBe('feather feather-heart');
    expect(icons[0].querySelector('svg').getAttribute('width')).toBe('22');
    expect(icons[0].querySelector('svg').getAttribute('aria-hidden')).toBe('true');
    expect(icons[1].querySelector('svg').getAttribute('class')).toBe('feather feather-circle');
    expect(icons[1].querySelector('svg').getAttribute('width')).toBe('20');
  });

  it('ThemeToggle: switches light and dark and keeps the choice on this device', async () => {
    localStorage.removeItem('kit-scheme');
    TestBed.configureTestingModule({ imports: [IconHost], providers: [provideKit()] });
    const fixture = TestBed.createComponent(IconHost);
    await fixture.whenStable();
    const button = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
    expect(button.className).toBe('icon-btn');
    expect(button.type).toBe('button');
    const before = button.getAttribute('aria-label');
    button.click();
    await fixture.whenStable();
    expect(button.getAttribute('aria-label')).not.toBe(before);
    expect(document.documentElement.dataset['scheme']).toBe(localStorage.getItem('kit-scheme'));
    expect(button.textContent).toBe(localStorage.getItem('kit-scheme') === 'dark' ? '☀' : '☾');
    localStorage.removeItem('kit-scheme');
    delete document.documentElement.dataset['scheme'];
  });

  it('JoinProblem: says what to do when demo meetings are not available', () => {
    TestBed.configureTestingModule({ imports: [JoinProblem] });
    const fixture = TestBed.createComponent(JoinProblem);
    fixture.componentRef.setInput('code', 'demo_unavailable');
    fixture.componentRef.setInput('message', 'Demo meetings are not available right now.');
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="alert"] h1')?.textContent).toBe('Demo meetings are not available right now');
    expect(el.textContent).toContain('Client ID, Client Secret');
    fixture.componentRef.setInput('code', 'too_early');
    fixture.detectChanges();
    expect(el.querySelector('h1')?.textContent).toBe('It is a little early');
  });

  it('Meeting: embeds the Angular SDK with the kit toolbar and config, and leaves on readyToClose', () => {
    TestBed.configureTestingModule({ imports: [MeetingHost] });
    const fixture = TestBed.createComponent(MeetingHost);
    fixture.detectChanges();
    const host = fixture.nativeElement.querySelector('[kit-meeting]') as HTMLElement;
    expect(host.className).toBe('meeting');
    expect(host.getAttribute('data-testid')).toBe('meeting');
    const sdk = fixture.debugElement.query(By.directive(MeetHourMeeting)).componentInstance as MeetHourMeeting;
    expect(sdk.domain).toBe('meethour.io');
    expect(sdk.apiBaseURL).toBe('api.meethour.io');
    expect(sdk.release).toBe('v2.4.6');
    expect(sdk.roomName).toBe('MHR1');
    expect(sdk.jwt).toBe('jwt');
    expect(sdk.pcode).toBe('pc');
    expect(sdk.apiKey).toBe('key');
    expect(sdk.userInfo).toEqual({ displayName: 'Jordan', email: '' });
    expect(sdk.configOverwrite).toEqual({ disableInviteFunctions: true, prejoinPageEnabled: false, toolbarButtons: ['microphone', 'hangup'] });
    expect(sdk.interfaceConfigOverwrite).toEqual({ DISABLE_TOURS: true, TOOLBAR_BUTTONS: ['microphone', 'hangup'] });
    const node = document.createElement('div');
    node.appendChild(document.createElement('iframe'));
    sdk.getIFrameRef(node);
    expect(node.style.height).toBe('100%');
    expect(node.querySelector('iframe')!.style.display).toBe('block');
    sdk.onReadyToClose();
    expect(fixture.componentInstance.left()).toBe(true);
  });
});
