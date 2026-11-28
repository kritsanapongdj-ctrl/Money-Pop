import { useEffect, useRef } from 'react';

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

// Only the dialog opened last reacts to keys, so Esc/Tab inside a confirm sheet never reach the dialog under it.
const stack = [];

/**
 * Keyboard behaviour every dialog needs: focus moves in on open and back to the opener on close,
 * Tab stays inside, Esc closes (when onClose is given).
 */
export function useDialog(onClose) {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const node = ref.current;
    const opener = document.activeElement;
    const token = {};
    stack.push(token);
    const items = () => Array.from(node.querySelectorAll(FOCUSABLE));

    (node.querySelector('[data-autofocus]') || items()[0] || node).focus();

    const onKey = (e) => {
      if (stack[stack.length - 1] !== token) return;
      if (e.key === 'Escape' && closeRef.current) {
        e.preventDefault();
        closeRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const list = items();
      if (!list.length) {
        e.preventDefault();
        return;
      }
      const first = list[0];
      const last = list[list.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === node)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      stack.splice(stack.indexOf(token), 1);
      if (opener && typeof opener.focus === 'function') opener.focus();
    };
  }, []);

  return ref;
}
