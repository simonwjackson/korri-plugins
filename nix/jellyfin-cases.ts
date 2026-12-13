// Every watching handler of plugins/jellyfin, turn by turn: the input korrid
// gives, the server's answers (shaped as Jellyfin 10.11.6's OpenAPI document
// gives them: BaseItemDtoQueryResult, BaseItemDto, UserItemDataDto), the
// requests the plugin must send, and its result. Invented data only: no
// address, id or token of a real server.
//
// nix/jellyfin.test.ts runs these in Node; nix/watching-eval.rs runs them
// through korrid's own evaluator (nix/jellyfin-cases-json.ts prints them as
// JSON for it).

export const base = "https://jellyfin.example.org"
export const authorization = 'MediaBrowser Token="{credential:access-token}"'
const settings = { plugin: { address: `${base}/` } }
const turnBase = { sourceId: "@dev:jellyfin", settings }

const MOVIE = "0b7f6c2e8a4d4e1f9c3b5a7d2e4f6a8b"
const SHOW = "1c8a7d3f9b5e4f2a8d4c6b8e3f5a7b9c"
const SEASON = "2d9b8e4a0c6f4a3b9e5d7c9f4a6b8c0d"
const EPISODE = "3eac9f5b1d7a4b4c8f6e8d0a5b7c9d1e"
const TAG = "9f8e7d6c5b4a39281706f5e4d3c2b1a0"

const release = (id: string) => [{ id, audio: false, format: "atFetch" }]
const cover = (id: string) => `${base}/Items/${id}/Images/Primary?tag=${TAG}`
const page = (Items: object[], StartIndex: number, TotalRecordCount: number) =>
  ({ status: 200, ok: true, url: `${base}/Items`, headers: { "content-type": "application/json; charset=utf-8" },
    text: JSON.stringify({ Items, TotalRecordCount, StartIndex }) })
const empty = (status: number) => ({ status, ok: status < 300, url: base, headers: {}, text: "" })
const userData = (ticks: number, Played: boolean, ItemId: string) => ({
  PlayedPercentage: null, PlaybackPositionTicks: ticks, PlayCount: Played ? 1 : 0, IsFavorite: false,
  LastPlayedDate: "2026-11-30T20:15:00.0000000Z", Played, Key: ItemId, ItemId,
})

export const movieItem = {
  Name: "A Film", ServerId: "f00d", Id: MOVIE, Overview: "Somebody goes somewhere.", RunTimeTicks: 71_234_500_000,
  ProductionYear: 1999, IsFolder: false, Type: "Movie", UserData: userData(12_000_000_000, false, MOVIE),
  ImageTags: { Primary: TAG }, ImageBlurHashes: {}, LocationType: "FileSystem", MediaType: "Video",
}
export const movieRow = {
  id: MOVIE, title: "A Film", year: 1999, durationSeconds: 7123.45, position: { seconds: 1200, played: false },
  description: "Somebody goes somewhere.", coverUrl: cover(MOVIE), releases: release(MOVIE),
}
export const showItem = {
  Name: "A Show", ServerId: "f00d", Id: SHOW, Overview: "Weekly.", ProductionYear: 2004, IsFolder: true, Type: "Series",
  UserData: { ...userData(0, false, SHOW), UnplayedItemCount: 3 }, ImageTags: { Primary: TAG }, LocationType: "FileSystem",
  MediaType: "Unknown",
}
export const showRow = { id: SHOW, title: "A Show", year: 2004, description: "Weekly.", coverUrl: cover(SHOW) }
const seasonItem = {
  Name: "Season 1", ServerId: "f00d", Id: SEASON, IndexNumber: 1, IsFolder: true, Type: "Season", SeriesName: "A Show",
  SeriesId: SHOW, ImageTags: {}, LocationType: "FileSystem", MediaType: "Unknown",
}
const specials = { ...seasonItem, Id: "4fbd0a6c2e8b4c5d9a7f9e1b6c8d0e2f", Name: "Specials", IndexNumber: 0 }
export const episodeItem = {
  Name: "Pilot", ServerId: "f00d", Id: EPISODE, Overview: "It begins.", RunTimeTicks: 13_000_000_000, IndexNumber: 1,
  ParentIndexNumber: 1, IsFolder: false, Type: "Episode", SeriesName: "A Show", SeriesId: SHOW, SeasonId: SEASON,
  SeasonName: "Season 1", UserData: userData(6_005_000_000, false, EPISODE), ImageTags: { Primary: TAG },
  LocationType: "FileSystem", MediaType: "Video",
}
export const episodeRow = {
  id: EPISODE, showId: SHOW, seasonId: SEASON, title: "Pilot", seasonNumber: 1, episodeNumber: 1,
  durationSeconds: 1300, position: { seconds: 600.5, played: false }, description: "It begins.",
  coverUrl: cover(EPISODE), releases: release(EPISODE),
}
// An episode without an image, overview, number or user data.
const bareEpisode = { Name: "Extra", Id: "5ace1b7d3f9c4d6e8b0a2c4e6f8a0b2c", Type: "Episode", SeriesId: SHOW, SeasonId: SEASON, SeriesName: "A Show" }
const bareRow = { id: bareEpisode.Id, showId: SHOW, seasonId: SEASON, title: "Extra", releases: release(bareEpisode.Id) }

const get = (path: string, query?: object) => ({ url: `${base}${path}`, ...(query && { query }), headers: { authorization }, timeoutMs: 15000 })
const post = (path: string, body?: object) => body
  ? { url: `${base}${path}`, method: "POST", timeoutMs: 15000, headers: { authorization, "content-type": "application/json" }, body: JSON.stringify(body) }
  : { url: `${base}${path}`, method: "POST", headers: { authorization }, timeoutMs: 15000 }
const list = (type: string, startIndex: number) => get("/Items", {
  includeItemTypes: type, recursive: true, fields: "Overview", enableImageTypes: "Primary", imageTypeLimit: 1,
  sortBy: "SortName", startIndex, limit: 200,
})
const images = { enableImageTypes: "Primary", imageTypeLimit: 1 }

// The user's libraries (GET /UserViews): two movies views and a shows view.
const VIEW = "7a1c3e5f7b9d4f0a8c2e4a6c8e0a2c4e", VIEW2 = "8b2d4f6a8c0e4a1b9d3f5b7d9f1b3d5f"
const view = (Id: string, CollectionType: string, Name: string) =>
  ({ Name, ServerId: "f00d", Id, IsFolder: true, Type: "CollectionFolder", CollectionType, ImageTags: {}, LocationType: "FileSystem" })
const views = page([view(VIEW, "movies", "Movies"), view(SHOW.replace("1c", "9e"), "tvshows", "Shows"), view(VIEW2, "movies", "Films")], 0, 3)
const userViews = { requests: [get("/UserViews")], responses: [views] }
// A movies view, listed directly (not recursive).
const listing = (parentId: string, paging?: object) => get("/Items", {
  parentId, includeItemTypes: "Movie", sortBy: "SortName", fields: "Overview", ...images, ...paging,
})
const otherMovie = { ...movieItem, Id: "0c8a7d3f9b5e4f2a8d4c6b8e3f5a7b9d", Name: "Another Picture", ParentId: null }

export interface Case {
  name: string
  operation: string
  input: object
  /** One entry per turn: the requests the plugin must send, and the answers. */
  turns: { requests: object[]; responses: object[] }[]
  result: unknown
}

export const cases: Case[] = [
  { name: "movies, first page of the first movies library", operation: "movies.list", input: { ...turnBase },
    turns: [userViews, { requests: [listing(VIEW, { startIndex: 0, limit: 200 })], responses: [page([movieItem], 0, 201)] }],
    result: { movies: [movieRow], cursor: `${VIEW}:1` } },
  { name: "movies, a library's last page goes on to the next library", operation: "movies.list", input: { ...turnBase, cursor: `${VIEW}:200` },
    turns: [userViews, { requests: [listing(VIEW, { startIndex: 200, limit: 200 })], responses: [page([movieItem], 200, 201)] }],
    result: { movies: [movieRow], cursor: `${VIEW2}:0` } },
  { name: "movies, the last library's last page", operation: "movies.list", input: { ...turnBase, cursor: `${VIEW2}:0` },
    turns: [userViews, { requests: [listing(VIEW2, { startIndex: 0, limit: 200 })], responses: [page([otherMovie], 0, 1)] }],
    result: { movies: [{ ...movieRow, id: otherMovie.Id, title: "Another Picture", coverUrl: cover(otherMovie.Id), releases: release(otherMovie.Id) }] } },
  { name: "movies, no movies library", operation: "movies.list", input: { ...turnBase },
    turns: [{ requests: [get("/UserViews")], responses: [page([view(VIEW, "tvshows", "Shows")], 0, 1)] }],
    result: { movies: [] } },
  { name: "shows, one page", operation: "shows.list", input: { ...turnBase },
    turns: [{ requests: [list("Series", 0)], responses: [page([showItem], 0, 1)] }],
    result: { shows: [showRow] } },
  { name: "seasons of a show", operation: "seasons.list", input: { ...turnBase, showId: SHOW },
    turns: [{ requests: [get(`/Shows/${SHOW}/Seasons`)], responses: [page([specials, seasonItem], 0, 2)] }],
    result: [{ id: specials.Id, showId: SHOW, title: "Specials", seasonNumber: 0 }, { id: SEASON, showId: SHOW, title: "Season 1", seasonNumber: 1 }] },
  { name: "episodes of a show, every season", operation: "episodes.list", input: { ...turnBase, showId: SHOW },
    turns: [{ requests: [get(`/Shows/${SHOW}/Episodes`, { fields: "Overview", ...images })], responses: [page([episodeItem, bareEpisode], 0, 2)] }],
    result: [episodeRow, bareRow] },
  { name: "continue watching, latest first", operation: "resume.list", input: { ...turnBase },
    turns: [{ requests: [get("/UserItems/Resume", { mediaTypes: "Video", includeItemTypes: "Movie,Episode", fields: "Overview", ...images })],
      responses: [page([episodeItem, movieItem, { Name: "Clip", Id: "6bdf2c8e4a0d4e7f9c1b3d5f7a9b1c3d", Type: "Video" }], 0, 3)] }],
    result: [{ kind: "episode", episode: episodeRow, showTitle: "A Show" }, { kind: "movie", movie: movieRow }] },
  { name: "search: shows by the server, movies by title in every movies library", operation: "search", input: { ...turnBase, text: " a fILM " },
    turns: [
      { requests: [get("/UserViews"), get("/Items", { searchTerm: " a fILM ", includeItemTypes: "Series", recursive: true, limit: 50, fields: "Overview", ...images })],
        responses: [views, page([showItem], 0, 1)] },
      { requests: [listing(VIEW), listing(VIEW2)], responses: [page([otherMovie, movieItem], 0, 2), page([], 0, 0)] },
    ],
    result: { movies: [movieRow], shows: [showRow] } },
  { name: "the stream of a release, no request", operation: "release.resolve-stream", input: { ...turnBase, releaseId: MOVIE },
    turns: [], result: { url: `${base}/Videos/${MOVIE}/stream?static=true`, headers: { authorization } } },
  { name: "mark watched", operation: "played.set", input: { ...turnBase, itemId: EPISODE, played: true },
    turns: [{ requests: [post(`/UserPlayedItems/${EPISODE}`)], responses: [{ ...empty(200), text: JSON.stringify(userData(0, true, EPISODE)) }] }],
    result: null },
  { name: "mark unwatched with a POST", operation: "played.set", input: { ...turnBase, itemId: MOVIE, played: false },
    turns: [{ requests: [post(`/UserItems/${MOVIE}/UserData`, { Played: false })], responses: [{ ...empty(200), text: JSON.stringify(userData(0, false, MOVIE)) }] }],
    result: null },
  { name: "progress of a movie", operation: "playback.report",
    input: { ...turnBase, movieId: MOVIE, seconds: 1200.25, played: false, deviceName: "thor" },
    turns: [{ requests: [post("/Sessions/Playing/Progress", { ItemId: MOVIE, PositionTicks: 12_002_500_000, CanSeek: true, PlayMethod: "DirectPlay" })], responses: [empty(204)] }],
    result: null },
  { name: "an episode played to its end", operation: "playback.report",
    input: { ...turnBase, episodeId: EPISODE, seconds: 1300, played: true, deviceName: "thor" },
    turns: [
      { requests: [post("/Sessions/Playing/Progress", { ItemId: EPISODE, PositionTicks: 13_000_000_000, CanSeek: true, PlayMethod: "DirectPlay" })], responses: [empty(204)] },
      { requests: [post("/Sessions/Playing/Stopped", { ItemId: EPISODE, PositionTicks: 13_000_000_000 })], responses: [empty(204)] },
    ],
    result: null },
]

/** Cases whose handler must throw, with a part of the message. */
export const failures = [
  { name: "no address", operation: "movies.list", input: { ...turnBase, settings: { plugin: {} } }, responses: [], message: "set the server address" },
  { name: "an IP address", operation: "resume.list", input: { ...turnBase, settings: { plugin: { address: "https://192.168.1.20:8920" } } }, responses: [], message: "DNS name" },
  { name: "plain HTTP", operation: "search", input: { ...turnBase, text: "x", settings: { plugin: { address: "http://jellyfin.example.org" } } }, responses: [], message: "https://" },
  { name: "a refused token", operation: "shows.list", input: { ...turnBase }, responses: [empty(401)], message: "credentialUnauthorized" },
  { name: "a forbidden token", operation: "resume.list", input: { ...turnBase }, responses: [empty(403)], message: "credentialUnauthorized" },
  { name: "an unknown show", operation: "episodes.list", input: { ...turnBase, showId: SHOW }, responses: [empty(404)], message: "show not found" },
  { name: "a server error", operation: "played.set", input: { ...turnBase, itemId: MOVIE, played: true }, responses: [empty(503)], message: "HTTP 503" },
  { name: "a bad cursor", operation: "movies.list", input: { ...turnBase, cursor: "200" }, responses: [], message: "invalid cursor" },
  { name: "a cursor whose library is gone", operation: "movies.list", input: { ...turnBase, cursor: "0d0d0d:0" }, responses: [views], message: "library of this cursor is gone" },
  { name: "a report with both ids", operation: "playback.report", input: { ...turnBase, movieId: MOVIE, episodeId: EPISODE, seconds: 1, played: false, deviceName: "thor" }, responses: [], message: "one movieId or one episodeId" },
]
