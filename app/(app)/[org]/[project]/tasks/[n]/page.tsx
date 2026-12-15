import { redirect } from "next/navigation";

/** Old Ziki task links open Discover's open projects. */
export default function OldZikiTaskPage() {
  redirect("/discover?open=true");
}
