"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Settings' big tabs across the top (#project-settings): the one whose address is open is selected. */
export function SettingsTabs({ tabs }: { tabs: Array<{ label: string; href: string }> }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Settings" className="overflow-x-auto overflow-y-hidden">
      <ul className="m-0 flex min-w-max list-none gap-1 border-b border-zk-border p-0">
        {tabs.map((tab) => {
          const on = pathname === tab.href;
          return (
            <li key={tab.href}>
              <Link
                href={tab.href}
                aria-current={on ? "page" : undefined}
                className={`-mb-px inline-flex h-12 items-center border-b-2 px-4 text-[15px] font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-blue ${
                  on ? "border-zk-accent text-zk-text" : "border-transparent text-zk-text2 hover:border-zk-border hover:text-zk-text"
                }`}
              >
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
