import { flushSync } from 'react-dom';
import './navigation.css';

export function transitionPage(update: () => void, back: boolean) {
  if (
    !document.startViewTransition ||
    document.hidden ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    update();
    return;
  }
  const transition = document.startViewTransition({
    types: [back ? 'back' : 'forward'],
    update: () => flushSync(update),
  });
  // A second navigation can supersede an animation before the first frame.
  void transition.ready.catch((error) => {
    if (error.name !== 'AbortError') throw error;
  });
}
