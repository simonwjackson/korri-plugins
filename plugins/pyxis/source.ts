import { base } from "./address.ts"
import { AUTHORIZATION, ready, request } from "./rpc.ts"
import type { Album, Track, Turn } from "./rpc.ts"

function releases(track: Track) {
  const { id, playableFormat: format } = track
  // Older v4 servers omit the key. A present format is authoritative.
  if (!("playableFormat" in track)) return [{ id, audio: true, format: "atFetch" }]
  switch (format?.status) {
    case "known": return [{ id, audio: true, format: { known: format.value.contentType } }]
    case "atFetch": return [{ id, audio: true, format: "atFetch" }]
    case "unavailable": case "unrecorded": return []
    default: throw new Error("unknown playable format")
  }
}

function albumRow({ id, title, artist, year, artworkUrl, tracks }: Album) {
  return { id, title, artist, trackCount: tracks.length,
    ...(year !== undefined && { year }), ...(artworkUrl && { coverUrl: artworkUrl }) }
}

function trackRows(album: Album) {
  return album.tracks.map((t) => ({ id: t.id, title: t.title, artist: t.artist,
    albumId: album.id, releases: releases(t),
    ...(t.artworkUrl && { coverUrl: t.artworkUrl }),
    ...(t.durationMs !== undefined && { durationSeconds: t.durationMs / 1000 }),
    ...(t.trackNumber !== undefined && { trackNumber: t.trackNumber }),
  }))
}

interface Play {
  id: string; trackId: string; deviceId: string; listenedAt: string
  completed: boolean; context: "queue"; albumId?: string
}

export const music = {
  "albums.list"(input: Turn & { cursor?: string }) {
    if (!input.responses.length) return request("library.albums.query", { cursor: input.cursor })
    const { albums, cursor } = ready(input, "library.albums.query")
    return { albums: albums.map(albumRow), ...(cursor !== undefined && { cursor }) }
  },

  "tracks.list"(input: Turn & { albumId: string; title: string; artist: string }) {
    if (!input.responses.length) return request("library.albums.query", { text: input.title, artist: input.artist })
    const page = ready(input, "library.albums.query")
    const album = page.albums.find((a) => a.id === input.albumId)
    if (album) return trackRows(album)
    // Pyxis continuations reject text and artist (library/query.rs).
    if (page.cursor !== undefined) return request("library.albums.query", { cursor: page.cursor })
    throw new Error("album no longer in library")
  },

  "release.resolve-stream"({ releaseId }: Turn & { releaseId: string }) {
    if (typeof releaseId !== "string" || !releaseId || releaseId === "." || releaseId === "..") {
      throw new Error("invalid track id")
    }
    return { url: `${base}/stream/${encodeURIComponent(releaseId)}`, headers: AUTHORIZATION }
  },

  "history.list"(input: Turn) {
    if (!input.responses.length) return request("listen.history.list", {})
    return ready(input, "listen.history.list").map(({ trackId, albumId }) =>
      ({ trackId, ...(albumId !== undefined && { albumId }) }))
  },

  "playback.report"(input: Turn & Play) {
    if (!input.responses.length) {
      const { id, trackId, albumId, deviceId, listenedAt, completed, context } = input
      return request("listen.events.append", { events: [{ id, trackId, albumId, deviceId, listenedAt, completed, context }] })
    }
    const { accepted, duplicates } = ready(input, "listen.events.append")
    if (!((accepted === 1 && duplicates === 0) || (accepted === 0 && duplicates === 1))) {
      throw new Error("play was not recorded")
    }
    return null
  },
}
