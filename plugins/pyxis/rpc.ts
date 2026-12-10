import { base } from "./address.ts"

// Fields read from pyxis-rpc-v4 (services/pyxis/src/rpc/contract.rs:
// RpcLibraryAlbum, RpcLibraryTrack, RpcPlayableFormat, RpcListenEvent).
export interface Track {
  id: string
  artist: string
  title: string
  durationMs?: number
  trackNumber?: number
  artworkUrl?: string
  playableFormat?:
    | { status: "known"; value: { contentType: string } }
    | { status: "atFetch" | "unrecorded" | "unavailable" }
}
export interface Album {
  id: string
  title: string
  artist: string
  year?: number
  artworkUrl?: string
  tracks: Track[]
}
interface Ready {
  "library.albums.query": { albums: Album[]; cursor?: string }
  "listen.history.list": { trackId: string; albumId?: string }[]
  "listen.events.append": { accepted: number; duplicates: number }
}
export interface Turn {
  sourceId: string
  responses: { ok: boolean; status: number; text: string }[]
}

// The person's API token is the `api-token` credential: korrid puts it in
// place of the name, over HTTPS to pyxis only (Korri ADR 0117). This folder
// never sees it.
export const AUTHORIZATION = { authorization: "Bearer {credential:api-token}" } as const

export function request(tag: keyof Ready, payload: object) {
  return {
    _tag: "HttpRequests" as const,
    requests: [{
      method: "POST", url: `${base}/rpc`, timeoutMs: 15000,
      headers: { "content-type": "application/json", "x-pyxis-contract": "pyxis-rpc-v4", ...AUTHORIZATION },
      body: JSON.stringify({ _tag: tag, payload }),
    }],
  }
}

// Never put the response text, server error message or unknown tag in an
// exception. A transport success is NOT necessarily an operation success.
export function ready<T extends keyof Ready>(input: Turn, tag: T): Ready[T] {
  const r = input.responses[input.responses.length - 1]
  if (r.status === 403 || r.status === 401) throw new Error("credentialUnauthorized")
  if (!r.ok) throw new Error("pyxis HTTP request failed")
  let reply
  try { reply = JSON.parse(r.text) } catch { throw new Error("invalid pyxis response") }
  if (reply?._tag === "rpc.failure" && reply.outcome?.status === "rejected" &&
      ["auth.required", "auth.invalidToken", "auth.insufficientScope"].includes(reply.outcome.value?.code)) {
    throw new Error("credentialUnauthorized")
  }
  if (reply?._tag !== tag || reply.outcome?.status !== "ready" || reply.outcome.value == null) {
    throw new Error("pyxis operation failed")
  }
  return reply.outcome.value
}
