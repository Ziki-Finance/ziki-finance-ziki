import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * The prompts Ziki's own LLM calls use (#prompts) live as Markdown files in `prompts/` at the app's root, so they can be
 * read and changed without touching the code around them. A file may start with an HTML comment saying what the prompt
 * is for and which `{{placeholders}}` it takes; that comment is not sent. `{{name}}` is replaced by the value of the
 * same name; a placeholder without a value is a bug and throws, so a renamed variable can't send a prompt with a gap.
 *
 * The production image copies the folder beside the server (Dockerfile), and the server runs from the app's root, as
 * the tests and the scripts do. In development a file is read again on every call, so an edit applies at once.
 */
const PROMPTS_DIR = path.join(process.cwd(), "prompts");

const cache = new Map<string, string>();

/** A prompt file's text, without its leading comment. `name` is the file name without `.md`. */
export function loadPrompt(name: string): string {
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error(`Invalid prompt name "${name}"`);
  const cached = process.env.NODE_ENV === "development" ? undefined : cache.get(name);
  if (cached !== undefined) return cached;
  const raw = readFileSync(path.join(PROMPTS_DIR, `${name}.md`), "utf8").replace(/\r\n/g, "\n");
  const text = raw.replace(/^\s*<!--[\s\S]*?-->\s*/, "").trim();
  cache.set(name, text);
  return text;
}

/** A prompt with its `{{placeholders}}` filled from `values`. */
export function renderPrompt(name: string, values: Record<string, string | number> = {}): string {
  return loadPrompt(name).replace(/\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}/g, (_, key: string) => {
    if (!(key in values)) throw new Error(`Prompt "${name}" needs a value for {{${key}}}`);
    return String(values[key]);
  });
}
