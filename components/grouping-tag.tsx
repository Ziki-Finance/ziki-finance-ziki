/** #1501: the tag a Feature or an Epic carries: by its title, on list rows and in its family. */
export function GroupingTag({ grouping, size = "md" }: { grouping: "feature" | "epic" | null | undefined; size?: "sm" | "md" }) {
  if (grouping !== "feature" && grouping !== "epic") return null;
  const tone = grouping === "epic"
    ? "border-violet-300 bg-violet-50 text-violet-800"
    : "border-sky-300 bg-sky-50 text-sky-800";
  const sizing = size === "sm" ? "px-1.5 py-0 text-[10px]" : "px-2 py-0.5 text-xs";
  return (
    <span data-testid="grouping-tag" className={`inline-flex shrink-0 items-center rounded-full border font-bold uppercase tracking-[0.06em] align-middle ${tone} ${sizing}`}>
      {grouping === "epic" ? "Epic" : "Feature"}
    </span>
  );
}
