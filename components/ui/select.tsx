"use client";

import type { ReactNode } from "react";
import {
  Button as AriaButton,
  Header,
  Label,
  ListBox,
  ListBoxItem,
  ListBoxSection,
  Popover,
  Select as AriaSelect,
  SelectValue,
  type Key,
} from "react-aria-components";
import { FIELD_CONTROL } from "@/lib/ui-style";
import { POPOVER_PANEL } from "./menu";

/** One choice; options with the same `group` are listed together under its name, in the order groups first appear. */
export type SelectOption = { value: string; label: ReactNode; textValue?: string; disabled?: boolean; group?: string };

/**
 * The app's one select (#app-look), on React Aria: a field showing the chosen option that opens a list to pick from.
 * Typing jumps to an option; arrow keys move; it posts `name` with the chosen value in a form, as a native select
 * does. Controlled with `value` and `onChange`, or uncontrolled with `defaultValue`.
 */
export function Select({
  options,
  value,
  defaultValue,
  onChange,
  name,
  label,
  labelClassName = "text-sm font-medium text-zk-text",
  "aria-label": ariaLabel,
  id,
  placeholder,
  disabled,
  required,
  invalid,
  "aria-describedby": describedBy,
  className = "",
  triggerClassName = "h-9",
  form,
}: {
  options: SelectOption[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  name?: string;
  /** The field's visible name, above it; without one, give `aria-label`. A `<label htmlFor>` outside doesn't name it. */
  label?: ReactNode;
  /** The visible label's look and spacing. */
  labelClassName?: string;
  "aria-label"?: string;
  id?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  /** Marks the field as wrong, with `aria-describedby` pointing at the message that says why. */
  invalid?: boolean;
  "aria-describedby"?: string;
  className?: string;
  /** The field's height and any look of its own; the shared field look by default. */
  triggerClassName?: string;
  form?: string;
}) {
  return (
    <AriaSelect
      id={id}
      name={name}
      form={form}
      aria-label={ariaLabel}
      placeholder={placeholder}
      isDisabled={disabled}
      isRequired={required}
      isInvalid={invalid}
      aria-describedby={describedBy}
      selectedKey={value}
      defaultSelectedKey={defaultValue}
      onSelectionChange={(key: Key | null) => onChange?.(key === null ? "" : String(key))}
      disabledKeys={options.filter((option) => option.disabled).map((option) => option.value)}
      className={`flex flex-col gap-1 ${className}`}
    >
      {label ? <Label className={labelClassName}>{label}</Label> : null}
      <AriaButton className={`${FIELD_CONTROL} flex w-full cursor-pointer items-center justify-between gap-2 text-left outline-none data-[focus-visible]:ring-2 data-[focus-visible]:ring-electric-blue data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 ${triggerClassName}`}>
        <SelectValue className="min-w-0 truncate data-[placeholder]:text-zk-muted" />
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-zk-muted"><path d="m6 9 6 6 6-6" /></svg>
      </AriaButton>
      <Popover offset={4} className={`${POPOVER_PANEL} min-w-(--trigger-width) py-1`}>
        <ListBox className="max-h-72 overflow-auto outline-none">
          {groupsOf(options).map(([group, items]) =>
            group === null ? (
              items.map(optionItem)
            ) : (
              <ListBoxSection key={group}>
                <Header className="px-3 pb-1 pt-2 text-[11px] font-bold uppercase tracking-wide text-zk-muted">{group}</Header>
                {items.map(optionItem)}
              </ListBoxSection>
            ),
          )}
        </ListBox>
      </Popover>
    </AriaSelect>
  );
}

/** The options in their groups, each group where its first option is; ungrouped options stand on their own. */
function groupsOf(options: SelectOption[]): [string | null, SelectOption[]][] {
  const groups: [string | null, SelectOption[]][] = [];
  for (const option of options) {
    const last = groups.at(-1);
    const group = option.group ?? null;
    const existing = group === null ? null : groups.find(([name]) => name === group);
    if (existing) existing[1].push(option);
    else if (group === null && last && last[0] === null) last[1].push(option);
    else groups.push([group, [option]]);
  }
  return groups;
}

function optionItem(option: SelectOption) {
  return (
    <ListBoxItem
      key={option.value}
      id={option.value}
      textValue={option.textValue ?? (typeof option.label === "string" ? option.label : option.value)}
      className="flex cursor-pointer items-center px-3 py-1.5 text-sm text-zk-text outline-none data-[focused]:bg-zk-chip data-[selected]:font-semibold data-[disabled]:cursor-default data-[disabled]:opacity-50"
    >
      {option.label}
    </ListBoxItem>
  );
}
