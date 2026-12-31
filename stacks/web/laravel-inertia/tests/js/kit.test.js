// The pages' helpers (resources/js/lib): texts, amounts, times, the days on offer, what this device keeps, the meeting
// embed's options.
import { afterEach, describe, expect, it } from 'vitest';
import { bookingToken, fill, formatTime, joinProblemTitle, keepOrder, keptOrders, money, nextWeekdays, ymd } from '../../resources/js/lib/kit.js';
import { embedOptions, scriptSrc } from '../../resources/js/lib/meeting.js';

afterEach(() => localStorage.clear());

describe('texts, amounts and times', () => {
  it('fills {words} and starts with a capital letter', () => {
    expect(fill('{noun} with your {host}', { noun: 'video visit', host: 'clinician' })).toBe('Video visit with your clinician');
    expect(fill('Pay {amount}', { amount: '$25.00' })).toBe('Pay $25.00');
    expect(fill('keep {unknown}', {})).toBe('Keep {unknown}');
    expect(fill(null)).toBe('');
  });

  it('writes amounts in minor units with the currency', () => {
    expect(money(2500, 'USD')).toBe('$25.00');
    expect(money(500, 'JPY')).toBe('¥500');
    expect(money(1800, 'EUR')).toContain('18.00');
    expect(money(1234, 'NOPE')).toBe('12.34 NOPE');
  });

  it('writes times in the kit time zone', () => {
    expect(formatTime('2026-12-30T10:00:00Z', 'UTC')).toBe('Wed 30 Dec, 10:00');
    expect(formatTime('2026-12-30T10:00:00Z', 'Asia/Kolkata')).toBe('Wed 30 Dec, 15:30');
  });

  it('offers the next weekdays only', () => {
    const days = nextWeekdays(7, new Date(2026, 11, 31)); // a Thursday
    expect(days.map(ymd)).toEqual(['2026-12-31', '2027-01-01', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08']);
    expect(days.every((d) => d.getDay() !== 0 && d.getDay() !== 6)).toBe(true);
  });

  it('names what went wrong when joining', () => {
    expect(joinProblemTitle('demo_unavailable')).toMatch(/Demo meetings/);
    expect(joinProblemTitle('too_early')).toMatch(/early/);
    expect(joinProblemTitle('plan_required')).toMatch(/plan/);
    expect(joinProblemTitle('meethour')).toBe('The meeting could not open');
  });
});

describe('what this device keeps', () => {
  it('keeps the booking token from the link, then reads it back', () => {
    expect(bookingToken('b_1', 'secret')).toBe('secret');
    expect(bookingToken('b_1', null)).toBe('secret');
    expect(bookingToken('b_2', null)).toBe('');
  });

  it('keeps the latest five orders with their tokens', () => {
    for (let i = 1; i <= 7; i++) keepOrder(`o_${i}`, `t_${i}`);
    keepOrder('o_5', 't_5');
    expect(keptOrders().map((o) => o.id)).toEqual(['o_5', 'o_7', 'o_6', 'o_4', 'o_3']);
  });
});

describe('the meeting embed', () => {
  const join = { domain: 'meethour.io', meetingId: 'MHR1', jwt: 'h.e.s', passcode: 'pc', apiKey: 'key 1', displayName: 'Jordan',
    scriptUrl: 'https://api.meethour.io/libs/v2.4.6/external_api.min.js', conference: { toolbar: ['microphone', 'hangup'], config: { prejoinPageEnabled: false } } };

  it('loads the script with the API key', () => {
    expect(scriptSrc(join)).toBe('https://api.meethour.io/libs/v2.4.6/external_api.min.js?apiKey=key%201');
    expect(scriptSrc({ ...join, scriptUrl: 'https://x.test/a.js?v=1' })).toBe('https://x.test/a.js?v=1&apiKey=key%201');
  });

  it('passes the toolbar as configOverwrite.toolbarButtons and the Config Settings as configOverwrite', () => {
    const parentNode = document.createElement('div');
    const o = embedOptions(join, parentNode);
    expect(o).toMatchObject({ roomName: 'MHR1', jwt: 'h.e.s', pcode: 'pc', apiKey: 'key 1', parentNode, userInfo: { displayName: 'Jordan' } });
    expect(o.configOverwrite).toEqual({ disableInviteFunctions: true, prejoinPageEnabled: false, toolbarButtons: ['microphone', 'hangup'] });
    expect(o.interfaceConfigOverwrite).toEqual({ DISABLE_TOURS: true, TOOLBAR_BUTTONS: ['microphone', 'hangup'] });
  });
});
