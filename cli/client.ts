/** Where the API is, the agent's key, and the project its calls are for. */
export type ZikiConfig = { url: string; apiKey: string; projectId: string | null };

export class ZikiApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown,
  ) {
    super(message);
    this.name = "ZikiApiError";
  }
}

export type RequestSpec = {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  query?: Record<string, string | number | boolean | undefined>;
  body?: Record<string, unknown>;
  headers?: Record<string, string>;
  /** Files sent in the call: multipart `file` parts, with the body as the `payload` part. */
  files?: { filename: string; bytes: Uint8Array }[];
  /** The path is at the site root, not under `/api/v1` (the project work feed). */
  siteRoute?: boolean;
};

/** Stands for the key's organisation slug in a site path (`/{org}/<project>/work`); the client fills it in. */
export const ORG_PLACEHOLDER = "{org}";

type FetchLike = typeof fetch;

/** A thin authenticated wrapper over `/api/v1`. Every call is one HTTP request. */
export class ZikiClient {
  private orgSlug: Promise<string> | null = null;

  constructor(
    readonly config: ZikiConfig,
    private readonly fetchImpl: FetchLike = fetch,
  ) {}

  /** The key's organisation slug, from GET /api/v1/agents/me (`org_slug`), read once. */
  private org(): Promise<string> {
    this.orgSlug ??= this.request({ method: "GET", path: "/agents/me" }).then((me) => {
      const slug = me && typeof me === "object" ? (me as { org_slug?: unknown }).org_slug : null;
      if (typeof slug !== "string" || !slug) throw new Error("GET /api/v1/agents/me returned no org_slug.");
      return slug;
    });
    this.orgSlug.catch(() => {
      this.orgSlug = null;
    });
    return this.orgSlug;
  }

  async request({ method, path, query, body, headers, files, siteRoute }: RequestSpec): Promise<unknown> {
    const sitePath = siteRoute && path.includes(ORG_PLACEHOLDER) ? path.replace(ORG_PLACEHOLDER, encodeURIComponent(await this.org())) : path;
    const url = new URL(siteRoute ? sitePath : `/api/v1${path}`, this.config.url);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    let payload: BodyInit | undefined;
    const requestHeaders: Record<string, string> = {
      Authorization: `Bearer ${this.config.apiKey}`,
      Accept: "application/json",
      ...headers,
    };
    if (files?.length) {
      const form = new FormData();
      if (body) form.set("payload", JSON.stringify(body));
      for (const file of files) form.append("file", new Blob([new Uint8Array(file.bytes)]), file.filename);
      payload = form;
    } else if (body) {
      requestHeaders["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const response = await this.fetchImpl(url, {
      method,
      headers: requestHeaders,
      body: payload,
    });
    const text = await response.text();
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    if (!response.ok) {
      const detail =
        data && typeof data === "object" && "error" in data
          ? String((data as { error: unknown }).error)
          : response.statusText;
      throw new ZikiApiError(`${response.status} ${detail}`, response.status, data);
    }
    return data;
  }
}
