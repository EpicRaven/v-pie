/** Outbound HTTP for the engine: retries dropped connections and says *why* a request failed.
 *  Node's fetch reports every network problem as "fetch failed"; the reason is hidden in err.cause. */

const REASONS: [RegExp, string][] = [
  [/ENOTFOUND|EAI_AGAIN/, "the address couldn't be looked up (DNS). Check your internet connection"],
  [/ECONNREFUSED/, "nothing is listening there. Is the server running?"],
  [/ECONNRESET|UND_ERR_SOCKET|other side closed|EPIPE/, "the connection was dropped mid-request"],
  [/ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|ConnectTimeout|TimeoutError|aborted due to timeout/, "it timed out"],
  [/ENETUNREACH|EHOSTUNREACH/, "the network is unreachable (no route; often a broken IPv6 setup or a VPN)"],
  [/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|SSL|TLS/i, "the secure connection failed (certificate). A proxy or antivirus may be intercepting HTTPS"],
  [/UND_ERR_HEADERS_TIMEOUT|UND_ERR_BODY_TIMEOUT/, "the server stopped responding"],
];

export class NetError extends Error {
  constructor(public host: string, public code: string, message: string) { super(message); this.name = "NetError"; }
}

function codeOf(e: any): string {
  const c = e?.cause;
  const parts = [e?.name, e?.code, c?.code, c?.name, c?.message, c?.cause?.code, e?.message].filter(Boolean);
  return parts.join(" ");
}

/** Turn a low-level fetch failure into a sentence a person can act on. */
export function explain(url: string, e: unknown): NetError {
  const host = (() => { try { return new URL(url).host; } catch { return url; } })();
  const raw = codeOf(e);
  const reason = REASONS.find(([re]) => re.test(raw))?.[1] ?? "the request didn't get through";
  const code = (raw.match(/\b(E[A-Z_]{3,}|UND_ERR_[A-Z_]+|[A-Z_]*CERT[A-Z_]*)\b/) ?? [])[1] ?? "";
  const proxied = !!(process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy);
  return new NetError(host, code, `Couldn't reach ${host}: ${reason}${code ? ` (${code})` : ""}.${proxied ? " A proxy is set in your environment." : ""}`);
}

/** Errors that mean the request never got an answer, so asking again is safe enough. */
const transient = (raw: string, post: boolean) =>
  /ECONNRESET|UND_ERR_SOCKET|other side closed|EPIPE|EAI_AGAIN|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|ConnectTimeout|ENETUNREACH|EHOSTUNREACH/.test(raw)
  || (!post && /TimeoutError|aborted due to timeout|UND_ERR_HEADERS_TIMEOUT/.test(raw));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** fetch with a per-attempt timeout, a few retries on dropped connections, and readable errors.
 *  HTTP error statuses are returned as-is; only network failures throw. */
export async function netFetch(url: string, init: RequestInit = {}, opts: { timeoutMs?: number; retries?: number } = {}): Promise<Response> {
  const { timeoutMs = 20_000, retries = 2 } = opts;
  const post = (init.method ?? "GET").toUpperCase() !== "GET";
  let last: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      last = e;
      if (attempt === retries || !transient(codeOf(e), post)) break;
      await sleep(600 * 3 ** attempt + Math.random() * 300);   // 0.6s, 1.8s, …
    }
  }
  throw explain(url, last);
}
