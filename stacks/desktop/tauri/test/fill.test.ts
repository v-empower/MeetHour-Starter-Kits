import { describe, expect, it } from 'vitest';
import { fillWith, formatClock, formatTime, nextDays, nextWeekdays, ymd } from '../src/lib/fill';
import { catalog, hasBooking, kitFromServer, makeFill, photoUrl, resolveKit, vars } from '../src/lib/kit';

describe('fillWith', () => {
  it('fills known words and capitalises the first letter', () => {
    expect(fillWith('{host} dashboard', { host: 'clinician' })).toBe('Clinician dashboard');
    expect(fillWith('Book a video {noun}', { noun: 'visit' })).toBe('Book a video visit');
    expect(fillWith('{count} seats left', { count: 3 })).toBe('3 seats left');
  });
  it('leaves unknown words as they are and copes with nothing', () => {
    expect(fillWith('Starts {time}', {})).toBe('Starts {time}');
    expect(fillWith(undefined, {})).toBe('');
    expect(fillWith('', { noun: 'x' })).toBe('');
  });
});

describe('use case texts', () => {
  it('fills every text of every use case with its own words', () => {
    for (const u of Object.values(catalog.useCases)) {
      const f = makeFill(u);
      const texts = [u.copy.cta, ...u.copy.steps.flat(), ...Object.values(u.copy.book), ...Object.values(u.copy.host), ...Object.values(u.copy.visit)];
      for (const text of texts) {
        const out = f(text, { time: 'Wed 30 Dec, 10:00', title: 'Yoga', count: 2 });
        expect(out).not.toMatch(/\{(noun|nounPlural|host|guest|time|title|count)\}/);
      }
    }
  });
  it('uses the use case nouns and labels', () => {
    const tele = catalog.useCases.telehealth;
    expect(vars(tele)).toEqual({ noun: 'visit', nounPlural: 'visits', host: 'clinician', guest: 'patient' });
    const support = catalog.useCases.support;
    expect(makeFill(support)(support.copy.host.title)).toBe(`${support.hostLabel} queue`);
  });
});

describe('the kit', () => {
  it('reads the theme and use case from kit.config.json, with the theme default use case', () => {
    expect(resolveKit(catalog, { theme: 'clinic', useCase: 'telehealth' }).useCase.key).toBe('telehealth');
    expect(resolveKit(catalog, { theme: 'yoga' }).useCase.key).toBe('paid-sessions');
    expect(resolveKit(catalog, { theme: 'nope' }).theme.key).toBe('clinic');
    expect(resolveKit(catalog, { theme: 'dental', appName: 'Bright Smiles' }).appName).toBe('Bright Smiles');
  });
  it('builds my-brand kits on the corporate theme', () => {
    const kit = resolveKit(catalog, { theme: 'my-brand', brand: { name: 'Acme Care', colors: { primary: '#123456', primary_hover: '#234567', dark: '#012345', accent: '#ff9900' } } });
    expect(kit.theme.key).toBe('my-brand');
    expect(kit.appName).toBe('Acme Care');
    expect(kit.theme.colors.primary).toBe('#123456');
    expect(kit.theme.texts.title).toBe(catalog.themes.find((t) => t.key === 'corporate')!.texts.title);
  });
  it('takes the theme, use case and name from the kit server when it answers', () => {
    const dental = catalog.themes.find((t) => t.key === 'dental')!;
    const kit = kitFromServer({ theme: dental, useCase: catalog.useCases.classroom, appName: 'Bright Smiles' });
    expect(kit?.theme.key).toBe('dental');
    expect(kit?.useCase.flow).toBe('group');
    expect(kit?.appName).toBe('Bright Smiles');
    expect(kitFromServer({ theme: dental, useCase: catalog.useCases.classroom })?.appName).toBe(dental.name);
  });
  it('ignores a server answer that is not a kit (the bundled copy stays)', () => {
    expect(kitFromServer(null)).toBeNull();
    expect(kitFromServer({ theme: { key: 'x' }, useCase: catalog.useCases.telehealth })).toBeNull();
    expect(kitFromServer({ theme: catalog.themes[0], useCase: { key: 'y' } })).toBeNull();
  });
  it('finds the theme photo on the kit server', () => {
    const clinic = catalog.themes.find((t) => t.key === 'clinic')!;
    expect(photoUrl(clinic, 'http://10.0.2.2:3000/')).toBe('http://10.0.2.2:3000/themes/clinic.jpg');
    expect(photoUrl({ ...clinic, photo: 'https://cdn.example.com/p.jpg' }, 'http://localhost:3000')).toBe('https://cdn.example.com/p.jpg');
    expect(photoUrl({ ...clinic, photo: '' }, 'http://localhost:3000')).toBeNull();
  });
  it('knows which kits have public booking', () => {
    expect(hasBooking(catalog.useCases.telehealth)).toBe(true);
    expect(hasBooking(catalog.useCases.support)).toBe(true);
    // Live shopping has a registration page (viewers register before the show).
    expect(hasBooking(catalog.useCases['live-shopping'])).toBe(true);
    expect(hasBooking({ ...catalog.useCases['live-shopping'], pages: ['home', 'visit', 'host'] })).toBe(false);
  });
});

describe('dates', () => {
  it('lists weekdays only, and plain days', () => {
    const friday = new Date(2026, 11, 25); // Fri 25 Dec 2026
    const days = nextWeekdays(3, friday).map(ymd);
    expect(days).toEqual(['2026-12-25', '2026-12-28', '2026-12-29']);
    expect(nextDays(3, friday).map(ymd)).toEqual(['2026-12-25', '2026-12-26', '2026-12-27']);
  });
  it('formats times in the kit time zone', () => {
    expect(formatTime('2026-12-30T10:00:00Z', 'UTC')).toBe('Wed 30 Dec, 10:00');
    expect(formatClock('2026-12-30T10:30:00Z', 'UTC', 'en-GB')).toBe('10:30');
    expect(formatTime('not a date', 'UTC')).toBe('');
    expect(formatTime('2026-12-30T10:00:00Z', 'Not/AZone')).not.toBe('');
  });
});
