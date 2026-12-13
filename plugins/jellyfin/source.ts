// The watching handlers (Korri ADR 0123) over Jellyfin's HTTP API. Each is a
// pure request turn (ADR 0016): it returns the requests it needs, korrid
// performs them and calls it again with every response so far. A failure
// throws; korrid reports the source as failing.
import { serverBase } from "./address.ts"
import { AUTHORIZATION, checked, get, post, queryResult, segment, turn } from "./http.ts"
import { IMAGES, listMovies, PAGE, search } from "./movies.ts"
import { episode, resumeRow, season, show } from "./records.ts"
import type { BaseItem, HttpResponse, QueryResult, ResumeRow, Turn } from "./wire.ts"

const TICKS_PER_SECOND = 10_000_000

// Shows are indexed recursively (movies are not; see movies.ts). korrid
// reads every page (at most 200); 200 items with an overview are far below
// the 4 MiB response bound.
const SHOWS = { includeItemTypes: "Series", recursive: true, fields: "Overview", ...IMAGES, sortBy: "SortName" } as const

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
    return listMovies(serverBase(input.settings), input)
  },

  // The cursor is the next page's StartIndex, as decimal text.
  "shows.list"(input: Turn & { cursor?: string }) {
    const base = serverBase(input.settings)
    const start = startIndex(input.cursor)
    if (!input.responses.length) return turn(get(base, "/Items", { ...SHOWS, startIndex: start, limit: PAGE }))
    const page = queryResult(last(input), "shows")
    return { shows: page.Items.map((item) => show(base, item)), ...nextCursor(page, start) }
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

  // Shows by the server's search; movies matched by title (movies.ts).
  search(input: Turn & { text: string }) {
    const base = serverBase(input.settings)
    if (typeof input.text !== "string") throw new Error("text must be a string")
    if (!input.text.trim()) return { movies: [], shows: [] }
    return search(base, input.text, input)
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
