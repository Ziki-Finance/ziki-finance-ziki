"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/** How long the scrollbar stays after the last scroll, in milliseconds. */
const SCROLLBAR_LINGER_MS = 900;

/**
 * A box of fixed height that scrolls on its own (#marketing-tasks-library): the page scrolls past it, and it scrolls
 * only when the pointer is on it. The top edge fades once it has scrolled down, the bottom edge while more is below.
 * Its scrollbar is hidden and shows only while it is being scrolled.
 */
export function ScrollFade({ maxHeight, label, children }: { maxHeight: number; label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ top: false, bottom: false });
  const [scrolling, setScrolling] = useState(false);

  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => setEdges({ top: box.scrollTop > 1, bottom: box.scrollTop + box.clientHeight < box.scrollHeight - 1 });
    const onScroll = () => {
      update();
      setScrolling(true);
      clearTimeout(timer);
      timer = setTimeout(() => setScrolling(false), SCROLLBAR_LINGER_MS);
    };
    update();
    box.addEventListener("scroll", onScroll, { passive: true });
    const resize = new ResizeObserver(update);
    resize.observe(box);
    return () => {
      clearTimeout(timer);
      box.removeEventListener("scroll", onScroll);
      resize.disconnect();
    };
  }, []);

  const fade = 40;
  const mask = `linear-gradient(to bottom, ${edges.top ? "transparent" : "#000"} 0, #000 ${fade}px, #000 calc(100% - ${fade}px), ${edges.bottom ? "transparent" : "#000"} 100%)`;
  return (
    <div
      ref={ref}
      role="region"
      aria-label={label}
      className="overflow-y-auto [scrollbar-width:thin]"
      // The scrollbar keeps its room and only turns transparent, so the rows don't shift when it shows.
      style={{ maxHeight, maskImage: mask, WebkitMaskImage: mask, scrollbarColor: scrolling ? "var(--zk-muted) transparent" : "transparent transparent" }}
    >
      {children}
    </div>
  );
}
