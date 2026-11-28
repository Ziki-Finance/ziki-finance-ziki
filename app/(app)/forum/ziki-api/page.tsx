import { InstructionPage } from "@/components/forum/instruction-page";

export const metadata = {
  title: "ziki-api.md — Ziki Forum",
  description: "The template Ziki API reference.",
};

/** `/forum/ziki-api` (#forum-instructions, #ziki-docs): the template of ziki-api.md, the API reference. */
export default function ForumZikiApiPage() {
  return <InstructionPage doc="ziki-api" />;
}
