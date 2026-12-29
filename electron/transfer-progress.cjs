'use strict';

// Keep OS feedback independent of the renderer and of the result sent to it.
async function trackTransfer(win, total, run, notify) {
  let done = 0;
  let title = 'Transfer interrupted';
  function bar(value) {
    try {
      if (!win.isDestroyed()) win.setProgressBar(value);
    } catch { /* Taskbar integration is optional. */ }
  }
  bar(0);
  try {
    const result = await run(confirmed => {
      done = confirmed;
      bar(done / total);
    });
    done = result?.done ?? total;
    title = done === total ? 'Transfer complete' : 'Transfer stopped';
    return result;
  } finally {
    bar(-1);
    try {
      if (!win.isDestroyed() && (!win.isVisible() || win.isMinimized() || !win.isFocused()))
        notify(title, done, total);
    } catch { /* Notification failures must not change the transfer result. */ }
  }
}

module.exports = { trackTransfer };
