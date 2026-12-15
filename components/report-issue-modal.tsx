"use client";

import { useCallback, useState, type ComponentProps } from "react";
import { useRouter } from "next/navigation";
import { CreateIssueForm } from "@/components/create-issue-form";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Modal } from "@/components/ui/modal";
import { buildDraftKey, removeDraftFromStorage } from "@/lib/form-drafts";

type FormProps = Omit<ComponentProps<typeof CreateIssueForm>, "variant" | "onCancel" | "onDirtyChange">;

/**
 * Quick report in a modal over the current page (#report-modal). Opened by the
 * intercepted /issues/new route, so a direct visit or refresh still shows the
 * full report page. The Modal gives the focus trap, Esc, an inert background
 * and focus return to whatever opened it.
 */
export function ReportIssueModal(props: FormProps) {
  const router = useRouter();
  const confirm = useConfirm();
  const [dirty, setDirty] = useState(false);

  // Every way out (close button, Cancel, Esc, a click on the dimmed page)
  // asks first when something unsent has been typed or attached.
  const requestClose = useCallback(async () => {
    if (dirty) {
      const discard = await confirm({
        title: "Discard this report?",
        body: "You've written something that hasn't been sent yet.",
        confirmLabel: "Discard",
        cancelLabel: "Keep writing",
        tone: "danger",
      });
      if (!discard) return;
      removeDraftFromStorage(
        buildDraftKey({ userId: props.currentUserId, formType: "create-bug", projectId: props.projectId }),
      );
    }
    router.back();
  }, [dirty, confirm, props.currentUserId, props.projectId, router]);

  return (
    <Modal isOpen onOpenChange={(open) => (open ? null : void requestClose())} title="Report an issue" hideTitle className="report-modal">
      <div className="relative">
        <div className="report-modal-header">
          <div>
            {/* The Modal's own heading names the dialog; this one is the visible title. */}
            <h2 aria-hidden="true">Report an issue</h2>
            <p>Tell us what happened. We&apos;ll sort out the details.</p>
          </div>
          <button type="button" className="report-modal-close" aria-label="Close" onClick={() => void requestClose()}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div className="report-modal-body">
          <CreateIssueForm {...props} variant="modal" onCancel={() => void requestClose()} onDirtyChange={setDirty} />
        </div>
      </div>
    </Modal>
  );
}
