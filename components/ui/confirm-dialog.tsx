"use client";

import { createContext, useCallback, useContext, useState } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";

export type ConfirmOptions = {
  /** Short question, shown as the dialog's heading. */
  title: string;
  /** Optional sentence explaining what the action will do. */
  body?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** "danger" reddens the confirm button and starts focus on Cancel. */
  tone?: "danger" | "primary";
};

type Confirm = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<Confirm | null>(null);

/**
 * Ask the user to confirm an action. Resolves true if they confirm, false if
 * they cancel, press Escape or dismiss the dialog.
 *
 * Without a provider this falls back to the browser's own prompt: an
 * unstyled dialog is a far smaller problem than a delete that happens with
 * no question asked. This file is the only place `window.confirm` may appear.
 */
export function useConfirm(): Confirm {
  const confirm = useContext(ConfirmContext);
  return (
    confirm ??
    (async ({ title, body }) =>
      window.confirm(body ? `${title}\n\n${body}` : title))
  );
}

type Request = { options: ConfirmOptions; resolve: (ok: boolean) => void };

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [request, setRequest] = useState<Request | null>(null);

  const confirm = useCallback<Confirm>(
    (options) => new Promise<boolean>((resolve) => setRequest({ options, resolve })),
    [],
  );

  const settle = useCallback(
    (ok: boolean) => {
      request?.resolve(ok);
      setRequest(null);
    },
    [request],
  );

  const options = request?.options;
  const danger = options?.tone === "danger";

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {/* Escape and a click on the backdrop both close it without choosing. */}
      <Modal isOpen={request !== null} onOpenChange={(open) => (open ? null : settle(false))} title={options?.title ?? ""} description={options?.body}>
        <div className="mt-5 flex justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            // On a destructive action the safe choice takes focus, so
            // Enter on a dialog you did not expect cancels it.
            // eslint-disable-next-line jsx-a11y/no-autofocus
            autoFocus={danger}
            onClick={() => settle(false)}
          >
            {options?.cancelLabel ?? "Cancel"}
          </Button>
          <Button
            type="button"
            variant={danger ? "danger" : "primary"}
            // Dialog focus management, mirroring the cancel button above.
            // eslint-disable-next-line jsx-a11y/no-autofocus
            autoFocus={!danger}
            onClick={() => settle(true)}
          >
            {options?.confirmLabel ?? "Confirm"}
          </Button>
        </div>
      </Modal>
    </ConfirmContext.Provider>
  );
}
