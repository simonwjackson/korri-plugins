import { test } from "node:test"
import assert from "node:assert/strict"
import * as plugin from "../plugins/pyxis/plugin.ts"
import { base } from "../plugins/pyxis/address.ts"

const h = plugin.handlers, sourceId = "@dev:pyxis"
const authorization = "Bearer {credential:api-token}"
const turn = { sourceId, responses: [] }
const reply = (_tag: string, value: unknown, status = "ready") => ({
  ok: true, status: 200, text: JSON.stringify({ _tag, outcome: { status, value } }),
})
const query = "library.albums.query", c = "opaque+/=="
const known = { status: "known", value: { format: "flac", contentType: "audio/flac", candidateId: "c", fidelity: { lossless: true } } }
const tracks = [known, { status: "atFetch", value: { candidateId: "x" } },
  { status: "unrecorded", value: { candidateId: "y" } }, { status: "unavailable" }].map((playableFormat, i) => ({
  id: `t${i}`, revision: 3, title: `title${i}`, artist: "guest", playableFormat,
  ...(i === 0 && { durationMs: 191012, trackNumber: 10, artworkUrl: `${base}/cover` }),
}))
const album = { id: "a", title: "compilation", artist: "various", year: 1983, revision: 2,
  tags: [], addedAt: "2026-08-22T12:00:00Z", artworkUrl: `${base}/art`, tracks }
const page = reply(query, { albums: [album], cursor: c })
const args = { ...turn, albumId: "a", artist: "various", title: "compilation" }
const request = (_tag: string, payload: object) => ({ _tag: "HttpRequests", requests: [{ url: `${base}/rpc`, method: "POST", timeoutMs: 15000,
  headers: { "content-type": "application/json", "x-pyxis-contract": "pyxis-rpc-v4", authorization }, body: JSON.stringify({ _tag, payload }) }] })

test("shelf passes the opaque cursor and returns album heads only", () => {
  assert.ok(!("hosts" in plugin) && !("credentialHost" in plugin))
  assert.deepEqual(h["albums.list"](turn), request(query, {}))
  assert.deepEqual(h["albums.list"]({ ...turn, cursor: c }), request(query, { cursor: c }))
  assert.deepEqual(h["albums.list"]({ sourceId, responses: [page] }), { cursor: c, albums: [
    { id: "a", title: "compilation", artist: "various", year: 1983, trackCount: 4, coverUrl: `${base}/art` }] })
})
test("exact album ID, continuation without filters, tracks in source order and each format", () => {
  assert.deepEqual(h["tracks.list"](args), request(query, { text: args.title, artist: args.artist }))
  const first = reply(query, { albums: [{ ...album, id: "other" }], cursor: c })
  assert.deepEqual(h["tracks.list"]({ ...args, responses: [first] }), request(query, { cursor: c }))
  assert.deepEqual(h["tracks.list"]({ ...args, responses: [first, page] }), tracks.map((t, i) => ({
    id: t.id, title: t.title, artist: "guest", albumId: "a",
    releases: i > 1 ? [] : [{ id: t.id, audio: true, format: i === 0 ? { known: "audio/flac" } : "atFetch" }],
    ...(i === 0 && { durationSeconds: 191.012, trackNumber: 10, coverUrl: `${base}/cover` }),
  })))
  assert.throws(() => h["tracks.list"]({ ...args, responses: [reply(query, { albums: [] })] }), /no longer/)
})
test("release route encodes one segment, never requests bytes", () => {
  assert.deepEqual(h["release.resolve-stream"]({ ...turn, releaseId: "a/b?c#d" }), { url: `${base}/stream/a%2Fb%3Fc%23d`, headers: { authorization } })
  assert.throws(() => h["release.resolve-stream"]({ ...turn, releaseId: ".." }))
})
test("history preserves event order and missing album; reporting replays the exact event", () => {
  const event = { id: "01M0K00000000000000000000C", trackId: "t1", deviceId: "aka", listenedAt: "2026-08-20T10:00:00Z", completed: true, context: "queue" as const }
  const older = { ...event, id: "01M0K00000000000000000000B", trackId: "t0", listenedAt: "2026-08-19T10:00:00Z", albumId: "a" }
  const history = "listen.history.list", append = "listen.events.append"
  assert.deepEqual(h["history.list"](turn), request(history, {}))
  assert.deepEqual(h["history.list"]({ sourceId, responses: [reply(history, [event, older])] }), [{ trackId: "t1" }, { trackId: "t0", albumId: "a" }])
  const call = { ...turn, ...event, albumId: "a" }
  assert.deepEqual(h["playback.report"](call), request(append, { events: [{ id: event.id, trackId: event.trackId, albumId: "a", deviceId: "aka", listenedAt: event.listenedAt, completed: true, context: "queue" }] }))
  for (const accepted of [1, 0]) assert.equal(h["playback.report"]({ ...call, responses: [reply(append, { accepted, duplicates: 1 - accepted })] }), null)
})
test("HTTP, wrong tags and rejected outcomes are errors; no service text in them", () => {
  for (const res of [{ ok: false, status: 403, text: "private" }, ...["auth.required", "auth.invalidToken", "auth.insufficientScope"].map(code => reply("rpc.failure", { code, message: "private" }, "rejected"))]) {
    assert.throws(() => h["albums.list"]({ sourceId, responses: [res] }), { message: "credentialUnauthorized" })
  }
  for (const res of [reply("other", []), reply(query, { message: "private" }, "invalid")]) {
    assert.throws(() => h["albums.list"]({ sourceId, responses: [res] }), { message: "pyxis operation failed" })
  }
})

test("pre-484fac2 v4 track defers its format to GET only when the key is absent", () => {
  const track = { artist: "guest", artworkUrl: `${base}/art`, durationMs: 1234, id: "trk", revision: 1, title: "track", trackNumber: 4 }
  const rows = (t: object) => h["tracks.list"]({ ...args, responses: [reply(query, { albums: [{ ...album, tracks: [t] }] })] })
  assert.deepEqual(rows(track), [{ id: "trk", title: "track", artist: "guest", albumId: "a", trackNumber: 4,
    durationSeconds: 1.234, coverUrl: `${base}/art`, releases: [{ id: "trk", audio: true, format: "atFetch" }] }])
  for (const format of [null, {}, { status: "new" }]) assert.throws(() => rows({ ...track, playableFormat: format }))
})
