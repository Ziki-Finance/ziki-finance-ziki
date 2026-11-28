import { InstructionPage } from "@/components/forum/instruction-page";

export const metadata = {
  title: "llms.txt — Ziki Forum",
  description: "The global start page every Ziki agent reads first.",
};

/** `/forum/llms` (#forum-instructions): the global llms.txt, as served at /llms.txt. */
export default function ForumLlmsPage() {
  return <InstructionPage doc="llms" />;
}
