// The two wires this source sits between.
//
// Ossicle: the subset of ossicle's generated contract that the handlers read
// (ossicle 3188f07, contracts/generated/ossicle.ts: RpcPosition 77-84,
// RpcEpisode 86-119, RpcPodcast 151-164, RpcPodcastDetail 166-169, the
// outcomes 249-285). Requests are `{ _tag, payload }`
// (services/ossicle/src/rpc/contract.rs, `#[serde(tag = "_tag", content = "payload")]`).
//
// Korri: the listening handlers' input and output (Korri ADR 0113,
// docs/briefs/2026-12-08-listening-slice-1-contract.md sections 4 and 8), and
// the request turns of ADR 0016 (services/korrid/SCRIPTING.md). Replace these
// with Korri's generated types once korrid exports them.

// ---- ossicle -----------------------------------------------------------------

export interface RpcPosition {
  episodeId: string
  seconds: number
  revision: number
  deviceId: string
  updatedAt: string
  played: boolean
}

export interface RpcEpisode {
  id: string
  podcastId: string
  title: string
  durationSeconds?: number
  publishedAt?: string
  audioPath: string
  // Required from ossicle e0d0736; an older server omits it.
  audioMimeType?: string
  position?: RpcPosition
}

export interface RpcPodcast {
  id: string
  title: string
  coverPath?: string
  episodeCount: number
}

export interface RpcPodcastDetail {
  podcast: RpcPodcast
  episodes: RpcEpisode[]
}

export interface RpcFailure {
  message: string
}

export type LibrarySnapshotOutcome =
  | { status: "ready"; value: RpcPodcast[] }
  | { status: "unavailable"; value: RpcFailure }

export type PodcastEpisodesOutcome =
  | { status: "ready"; value: RpcPodcastDetail }
  | { status: "unknownPodcast"; value?: undefined }
  | { status: "unavailable"; value: RpcFailure }

export type PositionWriteOutcome =
  | { status: "accepted"; value: RpcPosition }
  | { status: "conflict"; value: { theirs: RpcPosition; yours: number } }
  | { status: "unknownEpisode"; value?: undefined }
  | { status: "unavailable"; value: RpcFailure }

export type PositionMarkPlayedOutcome =
  | { status: "accepted"; value: RpcPosition }
  | { status: "unknownEpisode"; value?: undefined }
  | { status: "unavailable"; value: RpcFailure }

export type RpcRequest =
  | { _tag: "library.snapshot"; payload: Record<string, never> }
  | { _tag: "podcast.episodes"; payload: { podcastId: string } }
  | {
      _tag: "position.write"
      payload: {
        episodeId: string
        seconds: number
        baseRevision?: number
        deviceId: string
        force?: boolean
      }
    }
  | {
      _tag: "position.markPlayed"
      payload: { episodeId: string; played: boolean; deviceId: string }
    }

export type RpcResponse =
  | { _tag: "library.snapshot"; outcome: LibrarySnapshotOutcome }
  | { _tag: "podcast.episodes"; outcome: PodcastEpisodesOutcome }
  | { _tag: "position.write"; outcome: PositionWriteOutcome }
  | { _tag: "position.markPlayed"; outcome: PositionMarkPlayedOutcome }

// ---- Korri ---------------------------------------------------------------------

export interface PluginHttpRequest {
  url: string
  method?: "POST"
  headers?: Record<string, string>
  body?: string
  timeoutMs?: number
}

export interface PluginHttpRequests {
  _tag: "HttpRequests"
  requests: PluginHttpRequest[]
}

export interface PluginHttpResponse {
  status: number
  ok: boolean
  url: string
  headers: Record<string, string>
  text: string
}

export interface PodcastsListInput {
  sourceId: string
  responses: PluginHttpResponse[]
}

export interface EpisodesListInput {
  sourceId: string
  podcastId: string
  responses: PluginHttpResponse[]
}

export interface ResolveStreamInput {
  sourceId: string
  releaseId: string
  responses: PluginHttpResponse[]
}

export interface PlaybackReportInput {
  sourceId: string
  episodeId: string
  seconds: number
  played: boolean
  deviceName: string
  responses: PluginHttpResponse[]
}

export interface ListeningPodcast {
  id: string
  title: string
  coverUrl?: string
  episodeCount: number
}

export interface ListeningPosition {
  seconds: number
  played: boolean
  revision: number
}

export interface ListeningRelease {
  id: string
  audio: true
  format: { known: string } | "atFetch"
}

export interface ListeningEpisode {
  id: string
  podcastId: string
  title: string
  publishedAt?: string
  durationSeconds?: number
  position?: ListeningPosition
  releases: ListeningRelease[]
}

export interface ListeningStream {
  url: string
  contentType?: string
}
