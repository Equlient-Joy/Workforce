import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import { X } from "lucide-react";

function useSplitView() {
  const [wide, setWide] = useState(() => window.matchMedia("(min-width: 1200px)").matches);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 1200px)");
    const update = () => setWide(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return wide;
}

function CloseIcon() {
  return <X size={18} aria-hidden />;
}

function restoreRecordFocus(returnId: string, fallbackId: string, panel: HTMLElement | null) {
  requestAnimationFrame(() => {
    const active = document.activeElement;
    if (active !== document.body && !panel?.contains(active)) return;
    const trigger = document.getElementById(returnId);
    const fallback = document.getElementById(fallbackId);
    (trigger?.getClientRects().length ? trigger : fallback)?.focus({ preventScroll: true });
  });
}

export function DetailPanel({ title, onClose, children, returnFocusId, fallbackFocusId }: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  returnFocusId: string;
  fallbackFocusId: string;
}) {
  const wide = useSplitView();
  const id = useId();
  const closeButton = useRef<HTMLButtonElement>(null);
  const frame = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!wide) return;
    const panel = frame.current;
    panel?.addEventListener("focusout", onFocusOut);
    let focusWasInside = panel?.contains(document.activeElement) ?? false;
    function onFocusOut(event: FocusEvent) {
      focusWasInside = !event.relatedTarget || (event.relatedTarget instanceof Node && Boolean(panel?.contains(event.relatedTarget)));
    }
    const rememberFocus = () => { focusWasInside = true; };
    panel?.addEventListener("focusin", rememberFocus);
    closeButton.current?.focus({ preventScroll: true });
    return () => {
      panel?.removeEventListener("focusout", onFocusOut);
      panel?.removeEventListener("focusin", rememberFocus);
      if (focusWasInside) restoreRecordFocus(returnFocusId, fallbackFocusId, panel);
    };
  }, [wide, returnFocusId, fallbackFocusId]);

  if (wide) {
    return (
      <aside ref={(node) => { frame.current = node; }} className="panel-frame" aria-labelledby={id} onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}>
        <div className="panel-head">
          <h2 id={id}>{title}</h2>
          <button ref={closeButton} type="button" aria-label="Close details" className="icon-button" onClick={onClose}><CloseIcon /></button>
        </div>
        <div className="panel-body">{children}</div>
      </aside>
    );
  }

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="panel-overlay" />
        <Dialog.Content className="panel-dialog" aria-describedby={undefined} onCloseAutoFocus={(event) => {
          event.preventDefault();
          restoreRecordFocus(returnFocusId, fallbackFocusId, null);
        }}>
          <header className="panel-head">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close className="icon-button" aria-label="Close details"><CloseIcon /></Dialog.Close>
          </header>
          <div className="panel-body">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function Sheet({ title, description, trigger, children }: {
  title: string;
  description?: string;
  trigger: ReactElement;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="panel-overlay" />
        <Dialog.Content className="panel-dialog slide-menu" {...(!description && { "aria-describedby": undefined })}>
          <header className="panel-head">
            <div>
              <Dialog.Title>{title}</Dialog.Title>
              {description && <Dialog.Description>{description}</Dialog.Description>}
            </div>
            <Dialog.Close className="icon-button" aria-label={"Close " + title.toLowerCase()}><CloseIcon /></Dialog.Close>
          </header>
          <div className="panel-body">{children(() => setOpen(false))}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
