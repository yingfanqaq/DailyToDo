import type { ReactNode } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { useI18n } from "../i18n";

export type SortScope = "habit" | "task" | "reward";

/** Wraps a form field with a tooltip hint shown on focus. */
export function FieldHint({ hint, children }: { hint: string; children: ReactNode }) {
  return (
    <div className="hint-field" data-hint={hint}>
      {children}
    </div>
  );
}

/** A list item that supports drag-to-reorder via a drag handle. */
export function SortableListItem({
  scope,
  itemId,
  className,
  onClick,
  onSortMouseDown,
  children
}: {
  scope: SortScope;
  itemId: string;
  className?: string;
  onClick?: () => void;
  onSortMouseDown: (event: ReactMouseEvent<HTMLLIElement>, scope: SortScope, id: string) => void;
  children: ReactNode;
}) {
  return (
    <li
      className={["sortable-row", className ?? ""].join(" ").trim()}
      data-sort-scope={scope}
      data-sort-id={itemId}
      onClick={onClick}
      onMouseDown={(event) => onSortMouseDown(event, scope, itemId)}
    >
      {children}
    </li>
  );
}

/** Image lightbox overlay with zoom & pan. */
export function Lightbox({
  imageSrc,
  zoom,
  pan,
  onClose,
  onWheel,
  onMouseDown,
  onMouseMove,
  onMouseUp,
  onMouseLeave
}: {
  imageSrc: string;
  zoom: number;
  pan: { x: number; y: number };
  onClose: () => void;
  onWheel: (e: React.WheelEvent<HTMLDivElement>) => void;
  onMouseDown: (e: React.MouseEvent) => void;
  onMouseMove: (e: React.MouseEvent) => void;
  onMouseUp: () => void;
  onMouseLeave: () => void;
}) {
  const { t } = useI18n();
  return (
    <div
      className="image-lightbox-mask"
      onClick={onClose}
      onWheel={onWheel}
      onMouseMove={onMouseMove}
      onMouseUp={onMouseUp}
      onMouseLeave={onMouseLeave}
    >
      <div className="image-lightbox-inner" onClick={(e) => e.stopPropagation()}>
        <img
          src={imageSrc}
          alt=""
          draggable={false}
          style={{
            transform: `scale(${zoom}) translate(${pan.x / zoom}px, ${pan.y / zoom}px)`,
            cursor: "grab"
          }}
          onMouseDown={(e) => {
            e.stopPropagation();
            onMouseDown(e);
          }}
        />
      </div>
      <button
        className="image-lightbox-close"
        onClick={onClose}
        title={t("ui.close")}
      >
        ✕
      </button>
      {zoom !== 1 && (
        <span className="image-lightbox-zoom-hint">{Math.round(zoom * 100)}%</span>
      )}
    </div>
  );
}
