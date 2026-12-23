"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { cx } from "@/lib/cx";
import { IconButton } from "./icon-button";

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  className?: string;
  children: ReactNode;
}

/** The browser's own modal: it keeps focus inside, closes on Escape and gives focus back afterwards. */
export function Dialog({ open, onClose, title, className, children }: Props) {
  const box = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const dialog = box.current;
    if (!open || !dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [open]);

  return (
    <dialog
      ref={box}
      aria-labelledby={heading}
      onClose={onClose}
      // Only the backdrop reports the dialog itself as the target; its content covers the rest.
      onClick={(event) => event.target === event.currentTarget && onClose()}
      className={cx(
        "panel m-auto w-[calc(100%-1.5rem)] max-w-md overflow-hidden text-ink shadow-(--shadow) backdrop:bg-[#060c16]/60",
        className,
      )}
    >
      {open && (
        <div className="p-5">
          <div className="flex items-start justify-between gap-4">
            <h2 id={heading} className="pt-1.5 text-xl">
              {title}
            </h2>
            <IconButton label="Close" onClick={onClose} className="-mt-0.5 -mr-1.5">
              <X aria-hidden />
            </IconButton>
          </div>
          <div className="mt-3">{children}</div>
        </div>
      )}
    </dialog>
  );
}
