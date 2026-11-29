import { expect, it } from "vitest";
import { feedbackProductCards, feedbackProductName } from "@/lib/feedback-product-info";

it.each(["Backend", "Frontend", "API", "Mobile", "Desktop", "Unrecognised component"])("uses the product identity for %s regardless of repository visibility", name => {
  for (const visibility of ["public", "private"]) {
    const project = { name, slug: name.toLowerCase(), visibility, organisation: { name: "Zedu" } };
    expect(feedbackProductName(project)).toBe("Zedu");
  }
});
it("groups all codebases behind one product without publishing their descriptions", () => {
  const codebases = ["Backend", "Custom service", "Mobile"].map(name => ({ id: name, slug: name.toLowerCase(), name, description: "Internal architecture", visibility: "public" }));
  const cards = feedbackProductCards(codebases, "Zedu");
  expect(cards).toHaveLength(1);
  expect(cards[0].name).toBe("Zedu");
  expect(cards[0].description).toBe("Share your experience and help improve Zedu.");
  expect(feedbackProductCards([], "Zedu")).toEqual([]);
});
