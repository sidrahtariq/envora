// Thin API client. In dev (port 5173) the backend is on :8000; when served by the backend it is same-origin.
export const API = (typeof location !== "undefined" && location.port === "5173") ? "http://localhost:8000" : "";
const cache = new Map<string, any>();

export async function get<T = any>(path: string, opts: { cache?: boolean } = {}): Promise<T> {
  const key = "GET " + path;
  if (opts.cache && cache.has(key)) return cache.get(key);
  const r = await fetch(API + path);
  if (!r.ok) throw new Error((await safeErr(r)) || r.statusText);
  const j = await r.json();
  if (opts.cache) cache.set(key, j);
  return j;
}
export async function post<T = any>(path: string, body: any = {}, signal?: AbortSignal): Promise<T> {
  const r = await fetch(API + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal });
  if (!r.ok) throw new Error((await safeErr(r)) || r.statusText);
  return r.json();
}
async function safeErr(r: Response) { try { return (await r.json()).error; } catch { return ""; } }
export const layerUrl = (name: string, q = "") => `${API}/api/layers/${name}.png${q ? "?" + q : ""}`;
export const texUrl = (kind: string, bbox: number[], n: number, fp?: any) => `${API}/api/twin/texture/${kind}.png?bbox=${bbox.join(",")}&n=${n}${fp ? "&fp=" + encodeURIComponent(JSON.stringify(fp)) : ""}`;
