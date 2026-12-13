// Jellyfin's BaseItemDto to Korri's watching records (brief 2026-12-12,
// section 4, with the words movie and show). One release per item, named by
// the item id; its format is known only when the stream is fetched.
import type { BaseItem, Episode, Movie, Position, Release, ResumeRow, Season, Show } from "./wire.ts"

const TICKS_PER_SECOND = 10_000_000

export function seconds(ticks: number): number {
  return ticks / TICKS_PER_SECOND
}

function id(value: unknown, what: string): string {
  if (typeof value !== "string" || !value) throw new Error(`jellyfin: ${what} without an id`)
  return value
}

function title(item: BaseItem): string {
  if (typeof item.Name !== "string" || !item.Name) throw new Error(`jellyfin: item ${item.Id} has no name`)
  return item.Name
}

/** A whole number of 0 or more, as Korri's `u32` fields need. */
function count(value: unknown): number | undefined {
  return Number.isInteger(value) && (value as number) >= 0 ? value as number : undefined
}

// The image route needs no credential (OpenAPI: no security on
// /Items/{itemId}/Images/{imageType}); the tag names this version of it.
function coverUrl(base: string, item: BaseItem): string | undefined {
  const tag = item.ImageTags?.Primary
  if (typeof tag !== "string" || !tag) return undefined
  return `${base}/Items/${encodeURIComponent(item.Id!)}/Images/Primary?tag=${encodeURIComponent(tag)}`
}

function position(item: BaseItem): Position | undefined {
  const data = item.UserData
  if (!data || typeof data.PlaybackPositionTicks !== "number" || typeof data.Played !== "boolean") return undefined
  return { seconds: seconds(Math.max(0, data.PlaybackPositionTicks)), played: data.Played }
}

function releases(itemId: string): Release[] {
  return [{ id: itemId, audio: false, format: "atFetch" }]
}

/** The optional fields Movie, Show and Episode share. */
function details(base: string, item: BaseItem) {
  const cover = coverUrl(base, item)
  return {
    ...(typeof item.Overview === "string" && item.Overview !== "" ? { description: item.Overview } : {}),
    ...(cover !== undefined ? { coverUrl: cover } : {}),
  }
}

function playable(item: BaseItem) {
  const where = position(item)
  return {
    ...(typeof item.RunTimeTicks === "number" && item.RunTimeTicks >= 0 ? { durationSeconds: seconds(item.RunTimeTicks) } : {}),
    ...(where !== undefined ? { position: where } : {}),
  }
}

function year(item: BaseItem) {
  return Number.isInteger(item.ProductionYear) ? { year: item.ProductionYear as number } : {}
}

export function movie(base: string, item: BaseItem): Movie {
  const itemId = id(item.Id, "movie")
  return { id: itemId, title: title(item), ...year(item), ...playable(item), ...details(base, item), releases: releases(itemId) }
}

export function show(base: string, item: BaseItem): Show {
  return { id: id(item.Id, "show"), title: title(item), ...year(item), ...details(base, item) }
}

export function season(item: BaseItem): Season {
  const number = count(item.IndexNumber)
  return {
    id: id(item.Id, "season"), showId: id(item.SeriesId, `season ${item.Id} of a show`), title: title(item),
    ...(number !== undefined && { seasonNumber: number }),
  }
}

export function episode(base: string, item: BaseItem): Episode {
  const itemId = id(item.Id, "episode")
  const seasonNumber = count(item.ParentIndexNumber), episodeNumber = count(item.IndexNumber)
  return {
    id: itemId,
    showId: id(item.SeriesId, `episode ${itemId} of a show`),
    seasonId: id(item.SeasonId, `episode ${itemId} of a season`),
    title: title(item),
    ...(seasonNumber !== undefined && { seasonNumber }),
    ...(episodeNumber !== undefined && { episodeNumber }),
    ...playable(item),
    ...details(base, item),
    releases: releases(itemId),
  }
}

/** A Continue watching row, or nothing for an item that is neither. */
export function resumeRow(base: string, item: BaseItem): ResumeRow | undefined {
  if (item.Type === "Movie") return { kind: "movie", movie: movie(base, item) }
  if (item.Type !== "Episode") return undefined
  if (typeof item.SeriesName !== "string" || !item.SeriesName) {
    throw new Error(`jellyfin: episode ${item.Id} has no show name`)
  }
  return { kind: "episode", episode: episode(base, item), showTitle: item.SeriesName }
}
