// The watching handlers (Korri ADR 0123) over Jellyfin's HTTP API. Each is a
// pure request turn (ADR 0016): it returns the requests it needs, korrid
// performs them and calls it again with every response so far. A failure
// throws; korrid reports the source as failing.
import { serverBase } from "./address.ts"
import { AUTHORIZATION, checked, get, post, queryResult, segment, turn } from "./http.ts"
import { episode, movie, resumeRow, season, show } from "./records.ts"
import type { BaseItem, HttpResponse, QueryResult, ResumeRow, Turn } from "./wire.ts"

// korrid reads every page (at most 200); 200 items with an overview are
// far below the 4 MiB response bound.
const PAGE = 200
const SEARCH_LIMIT = 50
const TICKS_PER_SECOND = 10_000_000

// One Primary image tag per item keeps each response small.
const IMAGES = { enableImageTypes: "Primary", imageTypeLimit: 1 } as const
const LIST = { recursive: true, fields: "Overview", ...IMAGES, sortBy: "SortName" } as const

function last(input: Turn): HttpResponse {
  return input.responses[input.responses.length - 1]
}

/** The cursor is the next page's StartIndex, as decimal text. */
function startIndex(cursor: unknown): number {
  if (cursor === undefined) return 0
  if (typeof cursor !== "string" || !/^(0|[1-9]\d{0,9})$/.test(cursor)) throw new Error("jellyfin: invalid cursor")
  return Number(cursor)
}

function nextCursor(page: QueryResult & { Items: BaseItem[] }, start: number): { cursor?: string } {
  if (typeof page.TotalRecordCount !== "number") throw new Error("jellyfin: a page without TotalRecordCount")
  const end = start + page.Items.length
  return page.Items.length > 0 && end < page.TotalRecordCount ? { cursor: String(end) } : {}
}

function paged<T>(
  input: Turn & { cursor?: string }, type: "Movie" | "Series",
  map: (base: string, item: BaseItem) => T,
): ReturnType<typeof turn> | { items: T[]; cursor?: string } {
  const base = serverBase(input.settings)
  const start = startIndex(input.cursor)
  if (!input.responses.length) {
    return turn(get(base, "/Items", { includeItemTypes: type, ...LIST, startIndex: start, limit: PAGE }))
  }
  const page = queryResult(last(input), type === "Movie" ? "movies" : "shows")
  return { items: page.Items.map((item) => map(base, item)), ...nextCursor(page, start) }
}

function boolean(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") throw new Error(`${field} must be a boolean`)
  return value
}

interface Report {
  movieId?: string
  episodeId?: string
  seconds: number
  played: boolean
  deviceName: string
}

export const handlers = {
  "movies.list"(input: Turn & { cursor?: string }) {
    const page = paged(input, "Movie", movie)
    if ("_tag" in page) return page
    return { movies: page.items, ...(page.cursor !== undefined && { cursor: page.cursor }) }
  },

  "shows.list"(input: Turn & { cursor?: string }) {
    const page = paged(input, "Series", show)
    if ("_tag" in page) return page
    return { shows: page.items, ...(page.cursor !== undefined && { cursor: page.cursor }) }
  },

  "seasons.list"(input: Turn & { showId: string }) {
    const base = serverBase(input.settings)
    const showId = segment(input.showId, "showId")
    if (!input.responses.length) return turn(get(base, `/Shows/${showId}/Seasons`))
    return queryResult(last(input), "show").Items.map(season)
  },

  // Every season, in the server's order.
  "episodes.list"(input: Turn & { showId: string }) {
    const base = serverBase(input.settings)
    const showId = segment(input.showId, "showId")
    if (!input.responses.length) return turn(get(base, `/Shows/${showId}/Episodes`, { fields: "Overview", ...IMAGES }))
    return queryResult(last(input), "show").Items.map((item) => episode(base, item))
  },

  // Started items, the latest first (the server's order). Korri's rows are
  // movies and episodes only, so the query asks for those types.
  "resume.list"(input: Turn) {
    const base = serverBase(input.settings)
    if (!input.responses.length) {
      return turn(get(base, "/UserItems/Resume", {
        mediaTypes: "Video", includeItemTypes: "Movie,Episode", fields: "Overview", ...IMAGES,
      }))
    }
    return queryResult(last(input), "resume").Items
      .map((item) => resumeRow(base, item))
      .filter((row): row is ResumeRow => row !== undefined)
  },

  search(input: Turn & { text: string }) {
    const base = serverBase(input.settings)
    if (typeof input.text !== "string") throw new Error("text must be a string")
    if (!input.text.trim()) return { movies: [], shows: [] }
    if (!input.responses.length) {
      return turn(get(base, "/Items", {
        searchTerm: input.text, includeItemTypes: "Movie,Series", recursive: true, limit: SEARCH_LIMIT,
        fields: "Overview", ...IMAGES,
      }))
    }
    const items = queryResult(last(input), "search").Items
    return {
      movies: items.filter((item) => item.Type === "Movie").map((item) => movie(base, item)),
      shows: items.filter((item) => item.Type === "Series").map((item) => show(base, item)),
    }
  },

  // The original file, as stored (ADR 0123 point 6). No request.
  "release.resolve-stream"(input: Turn & { releaseId: string }) {
    const base = serverBase(input.settings)
    return { url: `${base}/Videos/${segment(input.releaseId, "releaseId")}/stream?static=true`, headers: { ...AUTHORIZATION } }
  },

  // Turns cannot send DELETE, so unmarking writes the user data instead.
  "played.set"(input: Turn & { itemId: string; played: boolean }) {
    const base = serverBase(input.settings)
    const itemId = segment(input.itemId, "itemId")
    const played = boolean(input.played, "played")
    if (!input.responses.length) {
      return turn(played ? post(base, `/UserPlayedItems/${itemId}`) : post(base, `/UserItems/${itemId}/UserData`, { Played: false }))
    }
    checked(last(input), "item")
    return null
  },

  // Session reports as the token's user; the server applies its own watched
  // rule. `Progress` for every report, then `Stopped` when played is true.
  // korrid's report has no paused state, so none is sent. The token names
  // the device, so deviceName is not sent.
  "playback.report"(input: Turn & Report) {
    const base = serverBase(input.settings)
    if ((input.movieId === undefined) === (input.episodeId === undefined)) {
      throw new Error("a report names one movieId or one episodeId")
    }
    const ItemId = input.movieId ?? input.episodeId
    segment(ItemId, input.movieId !== undefined ? "movieId" : "episodeId")
    if (typeof input.seconds !== "number" || !Number.isFinite(input.seconds) || input.seconds < 0) {
      throw new Error("seconds must be a number of 0 or more")
    }
    const played = boolean(input.played, "played")
    const PositionTicks = Math.round(input.seconds * TICKS_PER_SECOND)
    const [progress, stopped] = input.responses
    if (!progress) {
      // Every stream is the static original file: DirectPlay is a fact.
      return turn(post(base, "/Sessions/Playing/Progress", { ItemId, PositionTicks, CanSeek: true, PlayMethod: "DirectPlay" }))
    }
    checked(progress, "playback progress")
    if (!played) return null
    if (!stopped) return turn(post(base, "/Sessions/Playing/Stopped", { ItemId, PositionTicks }))
    checked(stopped, "playback stop")
    return null
  },
}
