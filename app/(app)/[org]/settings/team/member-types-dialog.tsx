"use client";

import { useEffect, useId, useRef } from "react";
import { Button } from "@/components/ui/button";
import { MemberTypeAccess } from "@/components/member-type-access";

type TypeRow = { id: string; name: string; security: boolean; allowed: boolean };

/**
 * #category-access: the types of work a member may see, from their menu in Team, for an owner or admin. Each tick is
 * saved as it changes; unticking a type hides its work from them everywhere.
 */
export function MemberTypesDialog({ userId, memberName, types, onClose }: {
  userId: string;
  memberName: string;
  types: TypeRow[];
  onClose: () => void;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (dialog.current?.open) return;
    dialog.current?.showModal();
    heading.current?.focus();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onClose={onClose}
      className="fixed inset-0 m-auto h-fit max-h-[calc(100dvh-2rem)] w-[calc(100%_-_2rem)] max-w-xl overflow-y-auto rounded-panel border border-zk-border bg-zk-surface p-0 text-zk-text shadow-none backdrop:bg-black/40"
    >
      <header className="flex flex-col gap-2 px-4 pt-4 sm:px-6 sm:pt-6">
        <h2 ref={heading} tabIndex={-1} id={titleId} className="m-0 text-lg font-bold leading-6 outline-none">
          Work {memberName} can see
        </h2>
        <p id={descriptionId} className="m-0 break-words text-sm leading-relaxed text-zk-muted">
          Untick a type and its work disappears for {memberName} everywhere: lists, search, counts, the work feed and its
          pages. Work they reported stays theirs to see.
        </p>
      </header>
      <div className="px-4 py-5 sm:px-6 sm:py-6">
        <MemberTypeAccess userId={userId} name={memberName} types={types} />
      </div>
      <footer className="flex justify-end border-t border-zk-divider px-4 py-4 sm:px-6">
        <Button type="button" onClick={() => dialog.current?.close()}>
          Done
        </Button>
      </footer>
    </dialog>
  );
}
