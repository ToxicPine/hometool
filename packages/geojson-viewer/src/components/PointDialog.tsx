import { useEffect, useId, useRef } from "react";
import type { PointDetail } from "../shared/types.ts";

interface PointDialogProps {
  point: PointDetail | null;
  returnFocus: HTMLElement | null | (() => HTMLElement | null);
  onClose: () => void;
}

export function PointDialog({ point, returnFocus, onClose }: PointDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (point !== null && !dialog.open) dialog.showModal();
    else if (point === null && dialog.open) dialog.close();
  }, [point]);

  function close() {
    const target =
      typeof returnFocus === "function" ? returnFocus() : returnFocus;
    onClose();
    queueMicrotask(() => target?.focus());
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
              {/* A MultiPoint's coordinates are numbered under their feature's
                  id, so say which feature this one came out of. */}
              {point.sourceFeatureId !== point.id && (
                <p>from feature {point.sourceFeatureId}</p>
              )}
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
