import type { State } from './model';

export function entryScreen(state: State | null, seen: boolean, demo: boolean) {
  if (!state) return 'waiting';
  if (state.account) return 'live';
  if (demo) return 'demo';
  if (state.status !== 'offline' || state.remembered || state.profiles?.length || seen) return 'home';
  return 'welcome';
}

const key = 'openvault.tourSeen';
export function hasSeenTour() {
  try { return localStorage.getItem(key) === '1'; }
  catch { return false; }
}
export function markTourSeen() {
  try { localStorage.setItem(key, '1'); }
  catch { /* The React state still remembers the choice for this run. */ }
}
