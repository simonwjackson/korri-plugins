// The four listening handlers (Korri ADR 0113) over ossicle's /rpc. Each is a
// pure request turn (ADR 0016): it returns the requests it needs, korrid
// performs them and calls it again with every response so far. A failure
// throws; korrid reports the source as failing.
import type {
  EpisodesListInput,
  ListeningEpisode,
  ListeningPodcast,
  ListeningRelease,
  ListeningStream,
  PlaybackReportInput,
  PluginHttpRequest,
  PluginHttpRequests,
  PluginHttpResponse,
  PodcastsListInput,
  ResolveStreamInput,
  RpcEpisode,
  RpcPodcast,
  RpcRequest,
  RpcResponse,
} from "./wire"

const RPC_TIMEOUT_MS = 15000

// `base` without a trailing slash, checked once: http(s), a DNS host, an
// optional port, nothing after it.
export function sourceBase(base: string): { base: string; host: string } {
  const match = /^(https?):\/\/([a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)(?::(\d{1,5}))?\/?$/.exec(base)
  if (!match) throw new Error(`ossicle base address must be http(s)://host[:port]: ${base}`)
  return { base: base.replace(/\/$/, ""), host: match[2] }
}

export function makeHandlers(base: string) {
  const rpc = (request: RpcRequest): PluginHttpRequest => ({
    url: `${base}/rpc`,
    method: "POST",
    // ossicle reads /rpc with axum's Json, which needs this header. No
    // Origin header: ossicle refuses a cross-origin one.
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(request),
    timeoutMs: RPC_TIMEOUT_MS,
  })

  // korrid routes a turn only to the plugin that declares the source, and
  // this plugin declares one, so the handlers take `sourceId` as korrid
  // gives it and only check its shape.
  const checkSource = (input: { sourceId: unknown }) => text(input.sourceId, "sourceId")

  function listPodcasts(input: PodcastsListInput): PluginHttpRequests | ListeningPodcast[] {
    checkSource(input)
    const [response] = input.responses
    if (!response) return turn(rpc({ _tag: "library.snapshot", payload: {} }))
    const reply = expect(response, "library.snapshot")
    if (reply.outcome.status !== "ready") throw failure("library.snapshot", reply.outcome)
    return reply.outcome.value.map((podcast) => podcastFor(base, podcast))
  }

  function listEpisodes(input: EpisodesListInput): PluginHttpRequests | ListeningEpisode[] {
    checkSource(input)
    const podcastId = text(input.podcastId, "podcastId")
    const [response] = input.responses
    if (!response) return turn(rpc({ _tag: "podcast.episodes", payload: { podcastId } }))
    const reply = expect(response, "podcast.episodes")
    if (reply.outcome.status !== "ready") throw failure("podcast.episodes", reply.outcome)
    return reply.outcome.value.episodes.map(episodeFor)
  }

  // A release id is the episode's `audioPath` (`/audio/<id>?v=<hash>`), so
  // the stream needs no request.
  function resolveStream(input: ResolveStreamInput): ListeningStream {
    checkSource(input)
    const releaseId = text(input.releaseId, "releaseId")
    if (!/^\/audio\/[^/?#]+(\?[^#]*)?$/.test(releaseId)) {
      throw new Error(`not an ossicle audio release: ${releaseId}`)
    }
    return { url: `${base}${releaseId}` }
  }

  // position.write without a revision; on a conflict, a forced write against
  // the revision ossicle reported (the device that plays is the one that is
  // right); then position.markPlayed when the episode is played.
  function reportPlayback(input: PlaybackReportInput): PluginHttpRequests | null {
    checkSource(input)
    const episodeId = text(input.episodeId, "episodeId")
    const deviceId = text(input.deviceName, "deviceName")
    if (typeof input.seconds !== "number" || !Number.isFinite(input.seconds) || input.seconds < 0) {
      throw new Error("seconds must be a number of 0 or more")
    }
    if (typeof input.played !== "boolean") throw new Error("played must be a boolean")
    // ossicle keeps whole seconds (PositionWriteRequest.seconds: u32).
    const seconds = Math.floor(input.seconds)
    const replies = input.responses.map(parse)
    const writes = replies.filter((r) => r._tag === "position.write")
    const marks = replies.filter((r) => r._tag === "position.markPlayed")
    const write = (extra: { baseRevision?: number; force?: boolean }) =>
      turn(rpc({ _tag: "position.write", payload: { episodeId, seconds, deviceId, ...extra } }))

    const lastWrite = writes[writes.length - 1]
    if (!lastWrite) return write({})
    if (lastWrite._tag !== "position.write") throw new Error("unreachable")
    const outcome = lastWrite.outcome
    if (outcome.status === "conflict") {
      if (writes.length > 1) throw new Error(`position of ${episodeId} conflicts after a forced write`)
      return write({ baseRevision: outcome.value.theirs.revision, force: true })
    }
    if (outcome.status !== "accepted") throw failure("position.write", outcome)
    if (!input.played) return null
    const lastMark = marks[marks.length - 1]
    if (!lastMark) {
      return turn(rpc({ _tag: "position.markPlayed", payload: { episodeId, played: true, deviceId } }))
    }
    if (lastMark._tag !== "position.markPlayed") throw new Error("unreachable")
    if (lastMark.outcome.status !== "accepted") throw failure("position.markPlayed", lastMark.outcome)
    return null
  }

  return {
    "podcasts.list": listPodcasts,
    "episodes.list": listEpisodes,
    "release.resolve-stream": resolveStream,
    "playback.report": reportPlayback,
  }
}

// ---- mapping: ossicle's records to Korri's -------------------------------------

function podcastFor(base: string, podcast: RpcPodcast): ListeningPodcast {
  const out: ListeningPodcast = {
    id: podcast.id,
    title: podcast.title,
    episodeCount: podcast.episodeCount,
  }
  // coverPath is same-origin and version-scoped (ossicle RpcPodcast).
  if (typeof podcast.coverPath === "string" && podcast.coverPath.startsWith("/")) {
    out.coverUrl = `${base}${podcast.coverPath}`
  }
  return out
}

function episodeFor(episode: RpcEpisode): ListeningEpisode {
  const release: ListeningRelease = {
    id: episode.audioPath,
    audio: true,
    format: typeof episode.audioMimeType === "string" && episode.audioMimeType.length > 0
      ? { known: episode.audioMimeType }
      : "atFetch",
  }
  const out: ListeningEpisode = {
    id: episode.id,
    podcastId: episode.podcastId,
    title: episode.title,
    releases: [release],
  }
  // RFC 3339 as ossicle gives it; korrid converts.
  if (typeof episode.publishedAt === "string") out.publishedAt = episode.publishedAt
  if (typeof episode.durationSeconds === "number") out.durationSeconds = episode.durationSeconds
  if (episode.position) {
    out.position = {
      seconds: episode.position.seconds,
      played: episode.position.played,
      revision: episode.position.revision,
    }
  }
  return out
}

// ---- turns -----------------------------------------------------------------------

function turn(...requests: PluginHttpRequest[]): PluginHttpRequests {
  return { _tag: "HttpRequests", requests }
}

function text(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0) throw new Error(`${field} must be a non-empty string`)
  return value
}

function parse(response: PluginHttpResponse): RpcResponse {
  if (!response.ok) {
    throw new Error(`ossicle /rpc answered HTTP ${response.status}: ${response.text.slice(0, 200)}`)
  }
  let reply: unknown
  try {
    reply = JSON.parse(response.text)
  } catch {
    throw new Error("ossicle /rpc answered with something that is not JSON")
  }
  if (typeof reply !== "object" || reply === null || typeof (reply as { _tag?: unknown })._tag !== "string") {
    throw new Error("ossicle /rpc answered without a _tag")
  }
  return reply as RpcResponse
}

function expect<T extends RpcResponse["_tag"]>(
  response: PluginHttpResponse,
  tag: T,
): Extract<RpcResponse, { _tag: T }> {
  const reply = parse(response)
  if (reply._tag !== tag) throw new Error(`ossicle answered ${reply._tag} to ${tag}`)
  return reply as Extract<RpcResponse, { _tag: T }>
}

function failure(tag: string, outcome: { status: string; value?: unknown }): Error {
  const message =
    typeof outcome.value === "object" && outcome.value !== null && "message" in outcome.value
      ? `: ${String((outcome.value as { message: unknown }).message)}`
      : ""
  return new Error(`ossicle ${tag}: ${outcome.status}${message}`)
}
