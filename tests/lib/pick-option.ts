import { fireEvent, screen, within } from "@testing-library/react";

/** Picks `option` in the app's Select named `field` (components/ui/select.tsx): opens its list, then clicks the option. */
export async function pickOption(field: string | RegExp, option: string | RegExp) {
  fireEvent.click(screen.getByRole("button", { name: field }));
  const list = await screen.findByRole("listbox");
  fireEvent.click(within(list).getByRole("option", { name: option }));
}
