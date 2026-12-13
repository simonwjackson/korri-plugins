// Requests to the Jellyfin server and the reading of its answers. A handler
// cannot fetch: it returns these requests and korrid calls it again with the
// responses (Korri ADR 0016). Turns send GET and POST only.
import type { HttpRequest, HttpRequests, HttpResponse, QueryResult } from "./wire.ts"

// The person's Jellyfin user token is the `access-token` credential. korrid
// puts the value in place of the name, over HTTPS to the request's own host
// only (Korri ADR 0117, ADR 0123). This folder never sees it.
export const AUTHORIZATION = { authorization: 'MediaBrowser Token="{credential:access-token}"' } as const

const TIMEOUT_MS = 15000

export function turn(...requests: HttpRequest[]): HttpRequests {
  return { _tag: "HttpRequests", requests }
}

export function get(base: string, path: string, query?: HttpRequest["query"]): HttpRequest {
  return { url: `${base}${path}`, ...(query && { query }), headers: { ...AUTHORIZATION }, timeoutMs: TIMEOUT_MS }
}

/** A POST with a JSON body, or with none. */
export function post(base: string, path: string, body?: object): HttpRequest {
  if (!body) return { url: `${base}${path}`, method: "POST", headers: { ...AUTHORIZATION }, timeoutMs: TIMEOUT_MS }
  return {
    url: `${base}${path}`, method: "POST", timeoutMs: TIMEOUT_MS,
    headers: { ...AUTHORIZATION, "content-type": "application/json" },
    body: JSON.stringify(body),
  }
}

/** One path segment: an item id as the server gave it. */
export function segment(value: unknown, field: string): string {
  if (typeof value !== "string" || !value || value === "." || value === "..") {
    throw new Error(`${field} must be a non-empty item id`)
  }
  return encodeURIComponent(value)
}

// Never put the response text in an exception: it is the server's, not ours.
export function checked(response: HttpResponse, what: string): HttpResponse {
  if (response.status === 401 || response.status === 403) throw new Error("credentialUnauthorized")
  if (response.status === 404) throw new Error(`jellyfin: ${what} not found`)
  if (!response.ok) throw new Error(`jellyfin: ${what} answered HTTP ${response.status}`)
  return response
}

export function queryResult(response: HttpResponse, what: string): Required<Pick<QueryResult, "Items">> & QueryResult {
  checked(response, what)
  let value: QueryResult
  try { value = JSON.parse(response.text) } catch { throw new Error(`jellyfin: ${what} answered with something that is not JSON`) }
  if (typeof value !== "object" || value === null || !Array.isArray(value.Items)) {
    throw new Error(`jellyfin: ${what} answered without Items`)
  }
  return value as Required<Pick<QueryResult, "Items">> & QueryResult
}
