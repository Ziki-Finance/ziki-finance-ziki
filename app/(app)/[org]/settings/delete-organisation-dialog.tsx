"use client";

import { useState } from "react";
import { deleteOrganisationAction } from "@/app/(app)/organisations/actions";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { FIELD_CONTROL, SECTION_TITLE } from "@/lib/ui-style";

export function DeleteOrganisationDialog({ organisationId, name }: { organisationId: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [typedName, setTypedName] = useState("");
  const matchesName = typedName.trim() === name;

  return (
    <>
      <Button
        type="button"
        variant="danger-secondary"
        onClick={() => {
          setTypedName("");
          setOpen(true);
        }}
      >
        Delete organisation
      </Button>
      {/* The red band below shows the title, so the dialog's own heading is for screen readers. */}
      <Modal isOpen={open} onOpenChange={setOpen} title={`Permanently delete ${name}?`} hideTitle role="alertdialog" className="p-0!">
        <div className="border-b border-zk-bad-bd bg-zk-bad-bg px-5 py-4">
          <p aria-hidden="true" className={SECTION_TITLE + " m-0 wrap-anywhere"}>
            Permanently delete {name}?
          </p>
          <p className="mt-1 text-sm text-zk-bad-fg">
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
            setOpen(false);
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
              // The safe choice takes focus, as in Confirm.
              // eslint-disable-next-line jsx-a11y/no-autofocus
              autoFocus
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="danger" disabled={!matchesName}>
              Delete organisation
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
