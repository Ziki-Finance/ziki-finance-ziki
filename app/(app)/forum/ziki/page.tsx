import { InstructionPage } from "@/components/forum/instruction-page";

export const metadata = {
  title: "ziki.md — Ziki Forum",
  description: "The template guide to how to use Ziki.",
};

/** `/forum/ziki` (#forum-instructions, #ziki-docs): the template of ziki.md, the guide to how to use Ziki. */
export default function ForumZikiPage() {
  return <InstructionPage doc="ziki" />;
}
