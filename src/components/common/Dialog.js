import React from 'react';
import { useDialog } from '../../hooks/useDialog';

/**
 * Backdrop + dialog panel with focus handling and Esc built in.
 * `onClose` is optional: leave it out for a dialog the user must answer.
 * `as` lets the panel be a <form>.
 */
export default function Dialog({
  onClose,
  labelledBy,
  zClass = 'z-50',
  closeOnBackdrop = false,
  as: Panel = 'div',
  className = '',
  children,
  ...rest
}) {
  const ref = useDialog(onClose);
  return (
    <div
      className={`fixed inset-0 bg-[#12161A]/70 ${zClass} flex items-center justify-center p-4 modal-contain`}
      onMouseDown={closeOnBackdrop && onClose ? (e) => { if (e.target === e.currentTarget) onClose(); } : undefined}
    >
      <Panel
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        tabIndex={-1}
        className={`focus:outline-none ${className}`}
        {...rest}
      >
        {children}
      </Panel>
    </div>
  );
}
