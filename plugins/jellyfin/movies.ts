// Movies come from the user's movies libraries, not from a recursive query.
//
// Measured on the owner's server (Jellyfin 10.11.6, 2026-12-13): a recursive
// `/Items?includeItemTypes=Movie` returns no movies, also under the library's
// own id, and a recursive `searchTerm` finds none, because the movies have
// `ParentId: null`. Asked directly under the library
// (`/Items?parentId=<view>`, not recursive) the server lists every movie,
// and ignores `searchTerm`. Shows are found recursively as usual. So the
// movie and the show queries stay apart: movies are read per movies view of
// `GET /UserViews` (`CollectionType` "movies"), and search matches movie
// titles here, from those listings. That also works on a server that does
// index movies recursively. A movie in a sub-folder of a library is not
// listed: the listing is not recursive.
import { get, queryResult, turn } from "./http.ts"
import { movie, show } from "./records.ts"
import type { HttpRequest, HttpResponse } from "./wire.ts"

export const PAGE = 200
export const SEARCH_LIMIT = 50
// One Primary image tag per item keeps each response small.
export const IMAGES = { enableImageTypes: "Primary", imageTypeLimit: 1 } as const
// korrid sends at most 8 requests in one turn.
const MAX_VIEWS = 8

/** The user's movies views, in the server's order. */
function moviesViews(response: HttpResponse): string[] {
  return queryResult(response, "libraries").Items
    .filter((item) => item.CollectionType === "movies")
    .map((item) => {
      if (typeof item.Id !== "string" || !/^[0-9A-Za-z-]+$/.test(item.Id)) throw new Error("jellyfin: a library without a usable id")
      return item.Id
    })
}

function viewListing(base: string, view: string, page?: { startIndex: number; limit: number }): HttpRequest {
  return get(base, "/Items", {
    parentId: view, includeItemTypes: "Movie", sortBy: "SortName", fields: "Overview", ...IMAGES, ...page,
  })
}

/** `<view id>:<start index>`: where the next page starts. */
function parseCursor(cursor: unknown): { view: string; start: number } | undefined {
  if (cursor === undefined) return undefined
  const match = typeof cursor === "string" ? /^([0-9A-Za-z-]+):(0|[1-9]\d{0,9})$/.exec(cursor) : null
  if (!match) throw new Error("jellyfin: invalid cursor")
  return { view: match[1], start: Number(match[2]) }
}

type Input = { responses: HttpResponse[] }

/** movies.list: turn 1 reads the views, turn 2 one page of one view. */
export function listMovies(base: string, input: Input & { cursor?: string }) {
  const at = parseCursor(input.cursor)
  const [views, page] = input.responses
  if (!views) return turn(get(base, "/UserViews"))
  const ids = moviesViews(views)
  const view = at ? at.view : ids[0]
  const start = at ? at.start : 0
  if (view === undefined) return { movies: [] }
  const index = ids.indexOf(view)
  if (index < 0) throw new Error("jellyfin: the movies library of this cursor is gone")
  if (!page) return turn(viewListing(base, view, { startIndex: start, limit: PAGE }))
  const result = queryResult(page, "movies")
  if (typeof result.TotalRecordCount !== "number") throw new Error("jellyfin: a page without TotalRecordCount")
  const end = start + result.Items.length
  const next = result.Items.length > 0 && end < result.TotalRecordCount
    ? `${view}:${end}`
    : index + 1 < ids.length ? `${ids[index + 1]}:0` : undefined
  return { movies: result.Items.map((item) => movie(base, item)), ...(next !== undefined && { cursor: next }) }
}

/** search: turn 1 reads the views and asks the server for shows; turn 2
 * lists each movies view, and movie titles are matched here. */
export function search(base: string, text: string, input: Input) {
  const [views, shows, ...listings] = input.responses
  if (!views) {
    return turn(get(base, "/UserViews"), get(base, "/Items", {
      searchTerm: text, includeItemTypes: "Series", recursive: true, limit: SEARCH_LIMIT, fields: "Overview", ...IMAGES,
    }))
  }
  const ids = moviesViews(views)
  if (ids.length > MAX_VIEWS) throw new Error(`jellyfin: search reads at most ${MAX_VIEWS} movies libraries`)
  if (ids.length > 0 && listings.length === 0) return turn(...ids.map((view) => viewListing(base, view)))
  const wanted = text.trim().toLowerCase()
  const movies = listings
    .flatMap((listing) => queryResult(listing, "movies").Items)
    .filter((item) => typeof item.Name === "string" && item.Name.toLowerCase().includes(wanted))
    .slice(0, SEARCH_LIMIT)
    .map((item) => movie(base, item))
  return { movies, shows: queryResult(shows, "search").Items.map((item) => show(base, item)) }
}
