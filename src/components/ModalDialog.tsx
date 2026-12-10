import { useLayoutEffect, useRef, type ReactNode } from 'react';

interface ModalDialogProps {
  labelledBy: string;
  onClose: () => void;
  className: string;
  children: ReactNode;
}

export function ModalDialog({ labelledBy, onClose, className, children }: ModalDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={labelledBy}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Tab') return;
        const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
          'a[href], button, input, select, textarea, [tabindex]',
        )).filter((element) => element.tabIndex >= 0 &&
          !element.matches(':disabled') && element.getClientRects().length > 0);
        const first = controls[0];
        const last = controls.at(-1);
        const boundary = event.shiftKey ? first : last;
        const wrapTo = event.shiftKey ? last : first;

        if (event.target === boundary && wrapTo) {
          event.preventDefault();
          wrapTo.focus();
        }
      }}
      className={className}
    >
      {children}
    </dialog>
  );
}
