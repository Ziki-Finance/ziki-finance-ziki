export type NoteSectionInfo = { key: string; name: string; description: string | null };

export const LAYERED_NOTE_SECTIONS: readonly NoteSectionInfo[] = [
  { key: "website-structure", name: "Website Structure", description: "How the website is built and how its pages connect." },
  { key: "overview", name: "Overview", description: "The product and what this project is for." },
  { key: "build-and-testing", name: "Build and Testing", description: "How to compile, run, and test the project." },
  { key: "checks-and-gating", name: "Checks and Gating", description: "Required checks, evidence, and release gates." },
];

export const BUILT_IN_NOTE_SECTIONS = LAYERED_NOTE_SECTIONS;

export function noteSectionKey(input: string): string | null {
  const key = input.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/g, "");
  return key.length >= 2 ? key : null;
}

export function noteSection(key: string): NoteSectionInfo {
  return LAYERED_NOTE_SECTIONS.find((section) => section.key === key) ?? {
    key, name: key.split("-").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" "), description: null,
  };
}
