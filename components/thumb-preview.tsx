"use client";

import { useEffect, useRef, useState } from "react";

/** How long the pointer rests on a thumbnail before its preview shows, so moving across a list doesn't flash them. */
const DELAY_MS = 300;
const MAX_WIDTH = 480;
const MAX_HEIGHT = 360;
const GAP = 12;
const EDGE = 8;

/**
 * A thumbnail that shows a larger floating preview of its image while the pointer rests on it (#1567). The preview
 * sits beside the thumbnail, flips to the other side or upwards to stay inside the window, takes no clicks (the row
 * under it still opens on click), and goes when the pointer leaves. Only where there is a pointer that hovers: touch
 * screens see the thumbnail as before.
 */
export function ThumbPreview({ src, children }: { src: string; children: React.ReactNode }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const show = () => {
    if (typeof window === "undefined" || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    timer.current = setTimeout(() => {
      const box = anchor.current?.getBoundingClientRect();
      if (!box) return;
      const width = Math.min(MAX_WIDTH, window.innerWidth - 2 * EDGE);
      // Beside the thumbnail on the right; on the left when there isn't room.
      const right = box.right + GAP;
      const left = right + width <= window.innerWidth - EDGE ? right : Math.max(EDGE, box.left - GAP - width);
      // Level with the thumbnail's top; moved up when it would run off the bottom.
      const top = Math.max(EDGE, Math.min(box.top, window.innerHeight - EDGE - MAX_HEIGHT));
      setPlace({ left, top });
    }, DELAY_MS);
  };
  const hide = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setPlace(null);
  };

  return (
    <span ref={anchor} onMouseEnter={show} onMouseLeave={hide} className="relative inline-flex shrink-0">
      {children}
      {place ? (
        <span
          aria-hidden="true"
          className="pointer-events-none fixed z-50 overflow-hidden rounded-panel border border-zk-border bg-zk-surface"
          style={{ left: place.left, top: place.top, maxWidth: MAX_WIDTH, maxHeight: MAX_HEIGHT, ...(size ? {} : { visibility: "hidden" }) }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- an attachment or screenshot link, sized by the browser */}
          <img
            src={src}
            alt=""
            onLoad={(event) => setSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
            onError={hide}
            className="block h-auto max-h-[360px] w-auto max-w-[480px] object-contain"
          />
        </span>
      ) : null}
    </span>
  );
}
