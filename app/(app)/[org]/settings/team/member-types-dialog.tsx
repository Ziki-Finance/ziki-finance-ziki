"use client";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { MemberTypeAccess } from "@/components/member-type-access";

type TypeRow = { id: string; name: string; security: boolean; allowed: boolean };

/**
 * #category-access: the types of work a member may see, from their menu in Team, for an owner or admin. Each tick is
 * saved as it changes; unticking a type hides its work from them everywhere.
 */
export function MemberTypesDialog({ userId, memberName, types, onClose }: {
  userId: string;
  memberName: string;
  types: TypeRow[];
  onClose: () => void;
}) {
  // Mounted only while open.
  return (
    <Modal
      isOpen
      onOpenChange={(open) => open || onClose()}
      title={`Work ${memberName} can see`}
      description={`Untick a type and its work disappears for ${memberName} everywhere: lists, search, counts, the work feed and its pages. Work they reported stays theirs to see.`}
      size="md"
    >
      <div className="py-5">
        <MemberTypeAccess userId={userId} name={memberName} types={types} />
      </div>
      <footer className="flex justify-end border-t border-zk-divider pt-4">
        <Button type="button" onClick={onClose}>
          Done
        </Button>
      </footer>
    </Modal>
  );
}
