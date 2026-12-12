"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MENU_ITEM_CLASS, MenuIcon } from "@/components/menu-item";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { setGroupingAction, setParentAction } from "@/app/actions/ticket-parents";

type Grouping = "feature" | "epic";

/**
 * #1501: Set parent, in the ticket's ⋯ menu: type the number of the ticket this one belongs under (in any project of
 * the organisation). With a parent already, it can also take the ticket out from under it.
 */
export function SetParentItem({ bugId, parentNumber }: { bugId: string; parentNumber: number | null }) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const inputId = useId();

  const run = (ref: string | null) => {
    setError(null);
    startTransition(async () => {
      const result = await setParentAction(bugId, ref);
      if (result.error) {
        setError(result.error);
        return;
      }
      toast(ref ? "Moved under its new parent." : "Taken out from under its parent.");
      setOpen(false);
      setValue("");
      router.refresh();
    });
  };

  return (
    <div>
      <button type="button" className={MENU_ITEM_CLASS} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <MenuIcon><path d="M6 3v12" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="6" r="3" /><path d="M18 9a9 9 0 0 1-9 9" /></MenuIcon>
        {parentNumber ? "Change parent" : "Set parent"}
      </button>
      {open ? (
        <form
          className="flex flex-col gap-2 px-3 pb-2 pt-1"
          onSubmit={(event) => {
            event.preventDefault();
            if (value.trim()) run(value.trim());
          }}
        >
          <label htmlFor={inputId} className="text-xs font-medium text-zk-text2">
            The ticket this one belongs under
          </label>
          {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
          <Input id={inputId} autoFocus value={value} onChange={(event) => setValue(event.target.value)} placeholder="#12" className="h-8 text-sm" />
          {error ? <p role="alert" className="m-0 text-xs font-medium text-zk-bad-fg">{error}</p> : null}
          <div className="flex items-center gap-2">
            <button type="submit" disabled={pending || !value.trim()} className="inline-flex h-7 items-center rounded-control bg-electric-blue-strong px-3 text-xs font-semibold text-white disabled:opacity-50">
              {pending ? "Saving…" : "Set parent"}
            </button>
            {parentNumber ? (
              <button type="button" disabled={pending} onClick={() => run(null)} className="inline-flex h-7 items-center rounded-full px-2.5 text-xs font-medium text-zk-text2 hover:bg-zk-chip">
                Remove parent (#{parentNumber})
              </button>
            ) : null}
          </div>
        </form>
      ) : null}
    </div>
  );
}

/** #1501: name the ticket a Feature or an Epic (a tag on it and in lists), or neither. */
export function NameAsItems({ bugId, grouping }: { bugId: string; grouping: Grouping | null }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();

  const choose = (next: Grouping | null) => {
    startTransition(async () => {
      const result = await setGroupingAction(bugId, next);
      if (result.error) {
        toast(result.error);
        return;
      }
      toast(next ? `Named ${next === "epic" ? "an Epic" : "a Feature"}.` : "No longer a Feature or an Epic.");
      router.refresh();
    });
  };

  const icon = <MenuIcon><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z" /><circle cx="7.5" cy="7.5" r="1.5" /></MenuIcon>;
  return (
    <>
      {grouping !== "feature" ? (
        <button type="button" className={MENU_ITEM_CLASS} disabled={pending} onClick={() => choose("feature")}>{icon}Name as Feature</button>
      ) : null}
      {grouping !== "epic" ? (
        <button type="button" className={MENU_ITEM_CLASS} disabled={pending} onClick={() => choose("epic")}>{icon}Name as Epic</button>
      ) : null}
      {grouping ? (
        <button type="button" className={MENU_ITEM_CLASS} disabled={pending} onClick={() => choose(null)}>{icon}Not {grouping === "epic" ? "an Epic" : "a Feature"}</button>
      ) : null}
    </>
  );
}
