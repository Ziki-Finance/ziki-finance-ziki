"use client";

import { useRef, useState } from "react";
import { deleteOrganisationAction } from "@/app/(app)/organisations/actions";
import { Button } from "@/components/ui/button";
import { FIELD_CONTROL, SECTION_TITLE } from "@/lib/ui-style";

export function DeleteOrganisationDialog({ organisationId, name }: { organisationId: string; name: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [typedName, setTypedName] = useState("");
  const matchesName = typedName.trim() === name;

  return (
    <>
      <Button
        type="button"
        variant="danger-secondary"
        aria-haspopup="dialog"
        onClick={() => {
          setTypedName("");
          dialog.current?.showModal();
          dialog.current?.querySelector<HTMLButtonElement>("[data-cancel]")?.focus();
        }}
      >
        Delete organisation
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby="delete-organisation-title"
        aria-describedby="delete-organisation-description"
        className="m-auto max-h-[calc(100dvh-2rem)] w-[min(28rem,calc(100vw-2rem))] overflow-y-auto rounded-panel border border-zk-border bg-zk-surface p-0 text-zk-text backdrop:bg-black/50"
      >
        <div className="border-b border-zk-bad-bd bg-zk-bad-bg px-5 py-4">
          <h2 id="delete-organisation-title" className={SECTION_TITLE + " wrap-anywhere"}>
            Permanently delete {name}?
          </h2>
          <p id="delete-organisation-description" className="mt-1 text-sm text-zk-bad-fg">
            This action can’t be undone.
          </p>
        </div>
        <form
          action={deleteOrganisationAction}
          onSubmit={(event) => {
            if (!matchesName) {
              event.preventDefault();
              return;
            }
            dialog.current?.close();
          }}
        >
          <div className="space-y-2 px-5 py-4">
            <input type="hidden" name="organisationId" value={organisationId} />
            <label htmlFor="confirm-organisation-name" className="block text-sm text-zk-text2 wrap-anywhere">
              Type <strong className="text-zk-text">{name}</strong> to confirm.
            </label>
            <input
              id="confirm-organisation-name"
              name="confirmName"
              autoComplete="off"
              spellCheck={false}
              required
              value={typedName}
              onChange={(event) => setTypedName(event.target.value)}
              className={FIELD_CONTROL + " h-9"}
            />
          </div>
          <div className="flex flex-wrap justify-end gap-2 border-t border-zk-divider px-5 py-4">
            <Button
              type="button"
              variant="secondary"
              data-cancel
              onClick={() => dialog.current?.close()}
            >
              Cancel
            </Button>
            <Button type="submit" variant="danger" disabled={!matchesName}>
              Delete organisation
            </Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
