import { useEffect, useId, useRef } from "react";
import type { PointDetail } from "../shared/types.ts";

interface PointDialogProps {
  point: PointDetail | null;
  returnFocus: HTMLElement | null;
  onClose: () => void;
}

export function PointDialog({ point, returnFocus, onClose }: PointDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (point !== null && !dialog.open) {
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
    } else if (point === null && dialog.open) {
      if (typeof dialog.close === "function") dialog.close();
      else dialog.removeAttribute("open");
    }
  }, [point]);

  function close() {
    onClose();
    queueMicrotask(() => returnFocus?.focus());
  }

  return (
    <dialog
      ref={dialogRef}
      className="point-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      {point !== null && (
        <div>
          <header>
            <div>
              <h2 id={titleId}>{point.id}</h2>
            </div>
            <button
              type="button"
              onClick={close}
              aria-label="Close point details"
            >
              ×
            </button>
          </header>
          <dl>
            <div>
              <dt>Longitude</dt>
              <dd>{point.coordinates[0].toFixed(6)}</dd>
            </div>
            <div>
              <dt>Latitude</dt>
              <dd>{point.coordinates[1].toFixed(6)}</dd>
            </div>
          </dl>
          <h3>Properties</h3>
          <pre>{JSON.stringify(point.properties, null, 2)}</pre>
        </div>
      )}
    </dialog>
  );
}
