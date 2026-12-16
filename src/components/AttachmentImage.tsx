import { useEffect, useState } from "react";
import { resolveAttachmentSrc } from "../api/httpTransport";
import type { AttachmentInfo } from "../types";

export function AttachmentImage({
  attachment,
  alt,
  className,
  onClickSrc
}: {
  attachment: AttachmentInfo;
  alt: string;
  className?: string;
  onClickSrc?: (src: string) => void;
}) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void resolveAttachmentSrc(attachment).then((resolved) => {
      if (active) setSrc(resolved);
    });
    return () => {
      active = false;
    };
  }, [attachment.id, attachment.absPath]);

  if (!src) {
    return (
      <div
        aria-label={alt}
        className={`animate-pulse bg-subtle/80 ${className ?? "h-20 w-24 rounded-lg border border-hairline"}`}
      />
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      onClick={onClickSrc ? () => onClickSrc(src) : undefined}
      className={className}
    />
  );
}
