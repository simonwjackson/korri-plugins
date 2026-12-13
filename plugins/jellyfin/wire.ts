// The two wires this source sits between.
//
// Jellyfin: the subset of the server's OpenAPI document (Jellyfin 10.11.6)
// that the handlers read and send. Every property is nullable or optional
// there; the mapping in records.ts decides what a missing one means.
//
// Korri: the watching handlers' results as korrid admits them
// (services/korrid/src/watching/source.rs, `deny_unknown_fields`; Korri ADR
// 0123) and the request turns of ADR 0016 (services/korrid/SCRIPTING.md).

// ---- Jellyfin ------------------------------------------------------------------

/** UserItemDataDto. */
export interface UserItemData {
  PlaybackPositionTicks?: number
  Played?: boolean
}

/** BaseItemDto, the fields this plugin reads. */
export interface BaseItem {
  Id?: string
  Name?: string | null
  Type?: string
  CollectionType?: string | null
  Overview?: string | null
  ProductionYear?: number | null
  RunTimeTicks?: number | null
  IndexNumber?: number | null
  ParentIndexNumber?: number | null
  SeriesId?: string | null
  SeriesName?: string | null
  SeasonId?: string | null
  ImageTags?: Record<string, string> | null
  UserData?: UserItemData | null
}

/** BaseItemDtoQueryResult. */
export interface QueryResult {
  Items?: BaseItem[]
  TotalRecordCount?: number
  StartIndex?: number
}

// ---- Korri ---------------------------------------------------------------------

export interface Position {
  seconds: number
  played: boolean
}

export interface Release {
  id: string
  audio: false
  format: "atFetch"
}

export interface Movie {
  id: string
  title: string
  year?: number
  durationSeconds?: number
  position?: Position
  description?: string
  coverUrl?: string
  releases: Release[]
}

export interface Show {
  id: string
  title: string
  year?: number
  description?: string
  coverUrl?: string
}

export interface Season {
  id: string
  showId: string
  title: string
  seasonNumber?: number
}

export interface Episode {
  id: string
  showId: string
  seasonId: string
  title: string
  seasonNumber?: number
  episodeNumber?: number
  durationSeconds?: number
  position?: Position
  description?: string
  coverUrl?: string
  releases: Release[]
}

export type ResumeRow =
  | { kind: "movie"; movie: Movie }
  | { kind: "episode"; episode: Episode; showTitle: string }

export interface Stream {
  url: string
  headers: Record<string, string>
}

export interface HttpRequest {
  url: string
  query?: Record<string, string | number | boolean>
  headers: Record<string, string>
  timeoutMs: number
  method?: "POST"
  body?: string
}

export interface HttpRequests {
  _tag: "HttpRequests"
  requests: HttpRequest[]
}

export interface HttpResponse {
  status: number
  ok: boolean
  url: string
  headers: Record<string, string>
  text: string
}

/** What every handler input carries beside its own fields. */
export interface Turn {
  sourceId: string
  settings: { plugin: Record<string, unknown> }
  responses: HttpResponse[]
}
