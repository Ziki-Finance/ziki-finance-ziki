"use client";

import { useState, useTransition } from "react";
import { toggleFavoriteAction } from "@/app/actions/favorites";

/** The star beside an issue's title (#902): favourite it for quick access, or take it off your favourites. */
export function FavoriteButton({ issueId, initialFavorite }: { issueId: string; initialFavorite: boolean }) {
  const [favorite, setFavorite] = useState(initialFavorite);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const label = favorite ? "Remove from favourites" : "Add to favourites";
  return (
    <button
      type="button"
      aria-pressed={favorite}
      aria-label={label}
      title={error ?? label}
      disabled={pending}
      data-testid="favorite-button"
      onClick={() => {
        setError(null);
        setFavorite(!favorite);
        startTransition(async () => {
          const result = await toggleFavoriteAction(issueId);
          if (result.error) {
            setFavorite(favorite);
            setError(result.error);
          } else if (typeof result.favorite === "boolean") {
            setFavorite(result.favorite);
          }
        });
      }}
      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zk-border bg-zk-surface transition-colors hover:bg-zk-chip focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-electric-blue disabled:opacity-60 ${
        favorite ? "text-zk-warn-fg" : "text-zk-muted hover:text-zk-text"
      }`}
    >
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill={favorite ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
        <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z" />
      </svg>
    </button>
  );
}
