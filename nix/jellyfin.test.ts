import { test } from "node:test"
import assert from "node:assert/strict"
import * as plugin from "../plugins/jellyfin/plugin.ts"
import { authorization, base, cases, episodeItem, failures, movieItem } from "./jellyfin-cases.ts"

type Handler = (input: object) => unknown
const handler = (operation: string) => (plugin.handlers as unknown as Record<string, Handler>)[operation]

test("the declaration: one watching source, both families, the address setting", () => {
  assert.equal(plugin.name, "jellyfin")
  assert.deepEqual(plugin.watching, { "@dev:jellyfin": { title: "Jellyfin" } })
  assert.ok(!("listening" in plugin) && !("hosts" in plugin))
  for (const op of ["movies.list", "shows.list", "seasons.list", "episodes.list", "resume.list",
    "release.resolve-stream", "playback.report", "played.set", "search", "settings.describe"]) {
    assert.equal(typeof handler(op), "function", op)
  }
  const { revision, schema } = plugin.handlers["settings.describe"]()
  assert.equal(revision, "1")
  assert.deepEqual(Object.keys(schema.properties), ["address"])
  assert.equal(schema.properties.address.type, "string")
  assert.equal(schema.properties.address["x-korri-scope"], "device")
})

for (const c of cases) {
  test(c.name, () => {
    const responses: object[] = []
    for (const [i, t] of c.turns.entries()) {
      assert.deepEqual(handler(c.operation)({ ...c.input, responses }), { _tag: "HttpRequests", requests: t.requests }, `turn ${i + 1}`)
      responses.push(...t.responses)
    }
    assert.deepEqual(handler(c.operation)({ ...c.input, responses }), c.result)
  })
}

for (const f of failures) {
  test(`throws: ${f.name}`, () => {
    assert.throws(() => handler(f.operation)({ ...f.input, responses: f.responses }), (e: Error) => e.message.includes(f.message))
  })
}

test("no server text reaches an error", () => {
  const input = { sourceId: "@dev:jellyfin", settings: { plugin: { address: base } } }
  const secret = { status: 500, ok: false, url: base, headers: {}, text: "private server detail" }
  assert.throws(() => handler("movies.list")({ ...input, responses: [secret] }), (e: Error) => !e.message.includes("private"))
  assert.throws(() => handler("movies.list")({ ...input, responses: [{ ...secret, status: 200, ok: true }] }), /not JSON/)
})

test("records keep only what the server gave", () => {
  const input = { sourceId: "@dev:jellyfin", settings: { plugin: { address: base } }, showId: episodeItem.SeriesId }
  const ok = (Items: object[]) => [{ status: 200, ok: true, url: base, headers: {}, text: JSON.stringify({ Items, TotalRecordCount: Items.length, StartIndex: 0 }) }]
  // A negative or fractional number is not a Korri season or episode number.
  const [odd] = handler("episodes.list")({ ...input, responses: ok([{ ...episodeItem, IndexNumber: -1, ParentIndexNumber: 1.5, ImageTags: {}, UserData: null, Overview: "" }]) }) as object[]
  assert.ok(!("episodeNumber" in odd) && !("seasonNumber" in odd) && !("coverUrl" in odd) && !("position" in odd) && !("description" in odd))
  // An episode without a season cannot be a Korri episode.
  assert.throws(() => handler("episodes.list")({ ...input, responses: ok([{ ...episodeItem, SeasonId: null }]) }), /season/)
  // An empty page ends paging even when the total says more.
  const page = { status: 200, ok: true, url: base, headers: {}, text: JSON.stringify({ Items: [], TotalRecordCount: 9, StartIndex: 0 }) }
  assert.deepEqual(handler("shows.list")({ ...input, responses: [page] }), { shows: [] })
  // A movies library that is empty ends that library's paging too.
  const views = { ...page, text: JSON.stringify({ Items: [{ Id: "v1", CollectionType: "movies" }], TotalRecordCount: 1, StartIndex: 0 }) }
  assert.deepEqual(handler("movies.list")({ ...input, responses: [views, page] }), { movies: [] })
  // Search without a movies library asks only for shows.
  const noMovies = { ...page, text: JSON.stringify({ Items: [{ Id: "v2", CollectionType: "tvshows" }], TotalRecordCount: 1, StartIndex: 0 }) }
  assert.deepEqual(handler("search")({ ...input, text: "x", responses: [noMovies, page] }), { movies: [], shows: [] })
  // An id is one path segment.
  const stream = handler("release.resolve-stream")({ ...input, releaseId: "a/b?c" }) as { url: string }
  assert.equal(stream.url, `${base}/Videos/a%2Fb%3Fc/stream?static=true`)
  assert.throws(() => handler("release.resolve-stream")({ ...input, releaseId: ".." }))
  assert.deepEqual(handler("search")({ ...input, text: "  " }), { movies: [], shows: [] })
  assert.ok(movieItem.Id)
})

test("addresses: a base path is kept, a trailing slash dropped, anything else refused", () => {
  const stream = (address: unknown) => handler("release.resolve-stream")({ settings: { plugin: { address } }, releaseId: "x", responses: [] })
  assert.deepEqual(stream("https://media.example.org:8920/jellyfin/"), { url: "https://media.example.org:8920/jellyfin/Videos/x/stream?static=true", headers: { authorization } })
  for (const bad of [undefined, "", 7, "https://[::1]", "https://10.0.0.1", "https://user@media.example.org", "https://media.example.org/?x=1", "https://media.example.org/#a", " https://media.example.org", "ftp://media.example.org"]) {
    assert.throws(() => stream(bad), /jellyfin: (set|the server address)/, String(bad))
  }
  assert.throws(() => handler("movies.list")({ responses: [] }), /set the server address/)
})
