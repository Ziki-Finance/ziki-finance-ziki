/** A tab that isn't built yet: a Coming soon badge, its name and what it will do. Autotest on Your App, Ideas on Marketing. */
export function ComingSoonPanel({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex flex-col items-center px-4 py-12 text-center">
      <span className="rounded-full bg-zk-chip px-3 py-1 text-[12px] font-semibold uppercase tracking-wide text-zk-text2">Coming soon</span>
      <h2 className="m-0 mt-4 text-[20px] font-semibold text-zk-text">{title} is coming soon</h2>
      <p className="m-0 mt-2 max-w-[34rem] text-[14px] leading-relaxed text-zk-text2">{description}</p>
    </div>
  );
}
