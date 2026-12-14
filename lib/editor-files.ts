import { attachmentKind } from "@/lib/attachments";

/**
 * Files pasted or dropped into the Markdown editor (#305). The browser holds them until the form is sent; they go with
 * it (lib/call-files.ts). The text names each one by its file name, `![shot.png](file:shot.png)`, and the server turns
 * that into the stored file's address.
 */

export const MAX_FILES_PER_DROP = 5;

/** Files carried by a paste or drop, ignoring plain text and HTML. */
export function filesFrom(data: { files?: FileList | File[] | null } | null | undefined): File[] {
  if (!data?.files) return [];
  return Array.from(data.files as ArrayLike<File>).slice(0, MAX_FILES_PER_DROP);
}

/** True while something with files is dragged over the editor. */
export function isFileDrag(types: readonly string[] | DOMStringList | null | undefined): boolean {
  if (!types) return false;
  return Array.from(types as ArrayLike<string>).includes("Files");
}

/** Pasted screenshots arrive as "image.png"; give them a findable name. */
export function nameForPasted(file: { name: string; type: string }, now = new Date()): string {
  if (file.name && file.name !== "image.png") return file.name;
  const ext = file.type.split("/")[1]?.replace("jpeg", "jpg") || "png";
  const stamp = now.toISOString().slice(0, 19).replace(/[:T]/g, "-");
  return `screenshot-${stamp}.${ext}`;
}

/** A name that can stand in a Markdown address as it is and that no other file in `taken` has. */
export function addressableName(name: string, taken: readonly string[]): string {
  const clean = name.normalize("NFKD").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+/, "").slice(-80) || "file";
  const dot = clean.lastIndexOf(".");
  const [base, extension] = dot > 0 ? [clean.slice(0, dot), clean.slice(dot)] : [clean, ""];
  let candidate = clean;
  for (let copy = 2; taken.includes(candidate); copy += 1) candidate = `${base}-${copy}${extension}`;
  return candidate;
}

/** The same files with every repeated name made its own, so a text naming one of them means exactly one. */
export function withDistinctNames(files: readonly File[]): File[] {
  const names: string[] = [];
  return files.map((file) => {
    const name = names.includes(file.name) ? addressableName(file.name, names) : file.name;
    names.push(name);
    return name === file.name ? file : new File([file], name, { type: file.type });
  });
}

export function markdownFor(file: { name: string; type: string }): string {
  return attachmentKind(file.type) === "image" ? `![${file.name}](file:${file.name})` : `[${file.name}](file:${file.name})`;
}

/** Those of the held files the text still names: one whose line was deleted isn't sent. */
export function filesNamedIn(text: string, files: readonly File[]): File[] {
  return files.filter((file) => text.includes(`](file:${file.name})`));
}

const objectUrls = new WeakMap<File, string>();

/** The text with each held file's own picture in place of its name, for the Preview tab. */
export function withObjectUrls(text: string, files: readonly File[]): string {
  return files.reduce((result, file) => {
    const address = `](file:${file.name})`;
    if (!result.includes(address)) return result;
    const url = objectUrls.get(file) ?? URL.createObjectURL(file);
    objectUrls.set(file, url);
    return result.replaceAll(address, `](${url})`);
  }, text);
}
