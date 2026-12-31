// Fills {noun}, {host}, {time} ... in kit texts. Pure, so the server and the pages share it.
import type { UseCase, Vars } from '../types/kit';

export function fillWith(text: string | undefined | null, vars: Vars): string {
  const out = String(text ?? '').replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  return out.charAt(0).toUpperCase() + out.slice(1);
}

/** The words a use case's texts are filled with: {noun}, {nounPlural}, {host}, {guest}. */
export function varsFor(u: UseCase): Vars {
  return { noun: u.session.noun, nounPlural: u.session.nounPlural, host: u.hostLabel.toLowerCase(), guest: u.guestLabel.toLowerCase() };
}
