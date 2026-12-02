// Shared focus and background management for the site's modal dialogs.
(function () {
  const stack = [];
  const savedInert = new Map();
  let savedOverflow = '';
  const focusableSelector = 'a[href], button, input:not([type="hidden"]), select, textarea, iframe, [tabindex], [contenteditable="true"]';

  function visible(node) {
    return node && node.isConnected && !node.closest('[hidden], [inert]') && node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden';
  }

  function focusable(dialog) {
    return Array.from(dialog.querySelectorAll(focusableSelector)).filter(node => !node.disabled && node.tabIndex >= 0 && visible(node));
  }

  function focusInside(frame, preferred) {
    const target = preferred && frame.dialog.contains(preferred) && visible(preferred)
      ? preferred : focusable(frame.dialog)[0] || frame.dialog;
    if (!target.hasAttribute('tabindex') && target === frame.dialog) target.tabIndex = -1;
    target.focus({ preventScroll: true });
  }

  function syncBackground() {
    savedInert.forEach((value, node) => { node.inert = value; });
    savedInert.clear();
    const frame = stack[stack.length - 1];
    if (!frame) {
      document.body.style.overflow = savedOverflow;
      return;
    }
    let branch = frame.dialog;
    while (branch.parentElement) {
      Array.from(branch.parentElement.children).forEach(node => {
        if (node !== branch) {
          savedInert.set(node, node.inert);
          node.inert = true;
        }
      });
      if (branch.parentElement === document.body) break;
      branch = branch.parentElement;
    }
    document.body.style.overflow = 'hidden';
  }

  function open(dialog, options = {}) {
    if (!dialog) return;
    const current = stack[stack.length - 1];
    if (current && current.dialog === dialog) return;
    if (stack.some(frame => frame.dialog === dialog)) return;
    const trigger = options.trigger || document.activeElement;
    if (!stack.length) savedOverflow = document.body.style.overflow;
    if (current) {
      current.lastFocus = document.activeElement;
      current.dialog.hidden = true;
      current.dialog.setAttribute('aria-hidden', 'true');
    }
    const frame = { dialog, trigger };
    stack.push(frame);
    dialog.hidden = false;
    dialog.setAttribute('aria-hidden', 'false');
    syncBackground();
    focusInside(frame, options.initialFocus);
  }

  function close(dialog) {
    const index = stack.findIndex(frame => frame.dialog === dialog);
    if (index < 0) return;
    const wasCurrent = index === stack.length - 1;
    const [frame] = stack.splice(index, 1);
    dialog.hidden = true;
    dialog.setAttribute('aria-hidden', 'true');
    dialog.dispatchEvent(new Event('site-dialog-close'));
    // Preserve the return path if a suspended dialog is removed.
    if (!wasCurrent) {
      if (stack[index] && dialog.contains(stack[index].trigger)) stack[index].trigger = frame.trigger;
      return;
    }
    const previous = stack[stack.length - 1];
    if (previous) {
      previous.dialog.hidden = false;
      previous.dialog.setAttribute('aria-hidden', 'false');
    }
    syncBackground();
    if (previous) {
      focusInside(previous, frame.trigger || previous.lastFocus);
    } else if (visible(frame.trigger)) {
      frame.trigger.focus({ preventScroll: true });
    } else {
      const main = document.getElementById('main-content');
      if (main) { main.tabIndex = -1; main.focus({ preventScroll: true }); }
    }
  }

  function focusSuccess(panel) {
    if (!visible(panel)) return;
    const current = stack[stack.length - 1];
    if (current && !current.dialog.contains(panel)) return;
    panel.tabIndex = -1;
    panel.focus({ preventScroll: true });
  }

  document.addEventListener('keydown', event => {
    const frame = stack[stack.length - 1];
    if (!frame) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      close(frame.dialog);
    } else if (event.key === 'Tab') {
      const items = focusable(frame.dialog);
      const index = items.indexOf(document.activeElement);
      if (!items.length || index < 0 || (event.shiftKey ? index === 0 : index === items.length - 1)) {
        event.preventDefault();
        let next = event.shiftKey ? items[items.length - 1] : items[0];
        if (index < 0 && frame.dialog.contains(document.activeElement)) {
          const direction = event.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
          const ordered = event.shiftKey ? items.slice().reverse() : items;
          next = ordered.find(node => document.activeElement.compareDocumentPosition(node) & direction) || next;
        }
        focusInside(frame, next);
      }
    }
  }, true);

  document.addEventListener('focusin', event => {
    const frame = stack[stack.length - 1];
    if (frame && !frame.dialog.contains(event.target)) focusInside(frame);
  });

  // Keep direct hidden changes and detached overlays consistent with the shared state.
  new MutationObserver(() => {
    const frame = stack[stack.length - 1];
    if (frame && (frame.dialog.hidden || !frame.dialog.isConnected)) close(frame.dialog);
    document.querySelectorAll('[role="dialog"]').forEach(dialog => {
      if (!dialog.hidden && !stack.some(item => item.dialog === dialog)) open(dialog);
      dialog.setAttribute('aria-hidden', String(dialog.hidden));
    });
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] });

  window.SiteDialogs = { open, close, focusSuccess };
})();
