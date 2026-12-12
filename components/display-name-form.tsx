"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { updateDisplayNameAction, type DisplayNameResult } from "@/app/actions/settings";
import { FieldError, useFieldErrors } from "@/components/ui/field-errors";
import { useToast } from "@/components/ui/toast";
import { DISPLAY_NAME_MAX } from "@/lib/display-name";
import { Avatar } from "@/components/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const FORM_ID = "display-name";

/** Change how your name appears on issues and comments (#293). */
export function DisplayNameForm({
  initialName,
  initialImage,
  avatarInitials,
  showAvatar = true,
}: {
  initialName: string;
  initialImage?: string | null;
  /** Optional initials shown beside the field (settings Account card). */
  avatarInitials?: string;
  showAvatar?: boolean;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const toast = useToast();
  const { fieldErrors, show, clear, attrs } = useFieldErrors(FORM_ID, formRef);
  const [name, setName] = useState(initialName);
  const [savedName, setSavedName] = useState(initialName);
  const [justSaved, setJustSaved] = useState(false);
  const [result, action, pending] = useActionState<DisplayNameResult | undefined, FormData>(
    async (previous, formData) => {
      const next = await updateDisplayNameAction(previous, formData);
      if (next.ok && next.name) {
        setName(next.name);
        setSavedName(next.name);
        setJustSaved(true);
      } else if (!next.ok) {
        setJustSaved(false);
      }
      return next;
    },
    undefined,
  );

  const trimmed = name.trim();
  const dirty = trimmed !== "" && trimmed !== savedName.trim();
  const saveDisabled = pending || !dirty;

  useEffect(() => {
    if (!result) return;
    if (result.ok) {
      clear();
      toast("Display name updated.", "success");
    } else {
      show({ error: result.error ?? "Enter a valid name.", field: result.field, fieldErrors: result.fieldErrors });
      document.getElementById("name")?.focus();
    }
  }, [result, show, clear, toast]);

  return (
    <form ref={formRef} action={action} className="settings-display-name-form" noValidate>
      {showAvatar && (
        <Avatar
          name={avatarInitials || savedName}
          image={initialImage}
          size="lg"
          className="!h-16 !w-16 !text-[22px]"
        />
      )}
      <div className="settings-display-name-copy">
        <label htmlFor="name" className="text-sm font-semibold text-zk-text">Display name</label>
        <p className="text-xs leading-relaxed text-zk-muted">
          Shown beside your issues and comments, including ones you&apos;ve already posted.
        </p>
      </div>
      <div className="settings-display-name-control">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <Input
            id="name"
            name="name"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setJustSaved(false);
            }}
            autoComplete="name"
            maxLength={DISPLAY_NAME_MAX + 20}
            required
            className="min-w-0 flex-1 sm:min-w-[220px]"
            {...attrs("name")}
          />
          <Button type="submit" disabled={saveDisabled} className="shrink-0">
            {pending ? "Saving…" : "Save name"}
          </Button>
        </div>
        <FieldError formId={FORM_ID} field="name" errors={fieldErrors} />
        {justSaved && !dirty ? (
          <span className="mt-2 inline-flex rounded-full bg-zk-ok-bg px-2.5 py-1 text-xs font-bold text-zk-ok-fg">
            Name saved
          </span>
        ) : null}
      </div>
    </form>
  );
}
