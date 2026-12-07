/** How many cards the Work Feed shows across all its sections (#1674). */
export const FEED_CAPACITY = 50;

/**
 * Shares the Work Feed's capacity between its sections (#1674): each section shows all of its items while they
 * fit, and the room the small sections leave goes to the bigger ones. With only todo items, Todo gets the whole
 * page; as the other sections fill up, each gets an even share and Todo shrinks to match. Returns how many cards
 * each section shows, in the order given.
 */
export function shareFeedCapacity(counts: readonly number[], capacity = FEED_CAPACITY): number[] {
  const shown = counts.map(() => 0);
  let left = capacity;
  let open = counts.map((count, index) => ({ count: Math.max(0, count), index })).filter((section) => section.count > 0);
  // Fill the smallest sections first: each takes all it has, up to an even share of what is left.
  while (open.length > 0 && left > 0) {
    const share = Math.floor(left / open.length);
    const fits = open.filter((section) => section.count <= share);
    if (fits.length === 0) {
      // Every section has more than its share: split what is left evenly, the extra cards to the first sections.
      const extra = left - share * open.length;
      open.forEach((section, position) => {
        shown[section.index] = share + (position < extra ? 1 : 0);
      });
      return shown;
    }
    for (const section of fits) {
      shown[section.index] = section.count;
      left -= section.count;
    }
    open = open.filter((section) => section.count > share);
  }
  return shown;
}
