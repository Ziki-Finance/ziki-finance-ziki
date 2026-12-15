"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setMemberTypeAccessAction } from "@/app/actions/category-access";
import { PadlockIcon } from "@/components/category-badge";

type TypeRow = { id: string; name: string; security: boolean; allowed: boolean };

/**
 * #category-access: in a member's dialog in Team, the types of work they may see, one checkbox each, for an owner or admin.
 * Unticking a type hides its work from them everywhere.
 */
export function MemberTypeAccess({ userId, name, types }: { userId: string; name: string; types: TypeRow[] }) {
  return (
    <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
      {types.map((type) => (
        <TypeCheckbox key={type.id} userId={userId} name={name} type={type} />
      ))}
    </ul>
  );
}

function TypeCheckbox({ userId, name, type }: { userId: string; name: string; type: TypeRow }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [allowed, setAllowed] = useState(type.allowed);
  const [error, setError] = useState<string | null>(null);
  return (
    <li>
      <label className="flex items-center gap-2 text-sm text-zk-text">
        <input
          type="checkbox"
          checked={allowed}
          disabled={pending}
          aria-label={`Let ${name} see ${type.name} work`}
          onChange={(event) => {
            const next = event.target.checked;
            setAllowed(next);
            setError(null);
            startTransition(async () => {
              const result = await setMemberTypeAccessAction(userId, type.id, next);
              if (result.error) {
                setAllowed(!next);
                setError(result.error);
              } else router.refresh();
            });
          }}
        />
        <span className="inline-flex items-center gap-1">
          {type.security ? <PadlockIcon /> : null}
          {type.name}
        </span>
      </label>
      {error ? <p role="alert" className="text-xs text-red-600">{error}</p> : null}
    </li>
  );
}
