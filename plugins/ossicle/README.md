# Ossicle (listening source)

`@simonwjackson:ossicle` lists the podcasts and episodes of an
Ossicle library (`~/code/sandbox/ossicle`) for Korri's listening
(Korri ADR 0113), gives each episode's audio address, and reports playback
back to Ossicle. It plays nothing: korrid hands the stream to a player
(ADR 0112; the `@korri` player).

This is a plugin folder for the DEV route (Korri ADR 0107). There is no
`plugin.nix` and no package: from a Korri checkout,

```sh
nix run .#korri-plugin-dev -- ~/code/sandbox/korri-personal-plugins/plugins/ossicle --host <device>
```

It loads as `@dev:ossicle`. It needs a korrid with listening (the
`listening-slice-1` work).

## Files

| File | Holds |
|---|---|
| `plugin.ts` | identity, `hosts`, the `listening` export (one source, `@dev:ossicle`) and the handler map |
| `address.ts` | Ossicle's base address; `hosts` is derived from it |
| `source.ts` | the four handlers and the mapping from Ossicle's records |
| `wire.ts` | the subset of Ossicle's contract (`contracts/generated/ossicle.ts` at 3188f07) and the listening handler shapes |

## Handlers

Every handler is a request turn (Korri ADR 0016): it returns
`{ _tag: "HttpRequests", requests }` and korrid calls it again with every
response so far. Requests go to `POST <base>/rpc` with
`Content-Type: application/json` and a body `{ _tag, payload }`, and no
`Origin` header (Ossicle refuses a cross-origin one). A failure throws.

| Handler | Ossicle | Result |
|---|---|---|
| `podcasts.list {sourceId}` | `library.snapshot` | `[{ id, title, coverUrl?, episodeCount }]`; `coverUrl` is `<base><coverPath>` |
| `episodes.list {sourceId, podcastId}` | `podcast.episodes` | `[{ id, podcastId, title, publishedAt?, durationSeconds?, position?: { seconds, played, revision }, releases: [{ id, audio: true, format }] }]`, in Ossicle's order |
| `release.resolve-stream {sourceId, releaseId}` | none | `{ url: <base><releaseId> }` |
| `playback.report {sourceId, episodeId, seconds, played, deviceName}` | `position.write`, then `position.markPlayed` | `null` |

- A release id is the episode's `audioPath` (`/audio/<episode>?v=<hash>`),
  so resolving a stream needs no request. Ossicle serves it with Range.
- `format` is `{ known: <audioMimeType> }`; an Ossicle older than e0d0736
  sends no `audioMimeType`, and the format is `"atFetch"`.
- `publishedAt` passes through as Ossicle gives it (RFC 3339).
- `playback.report` writes whole seconds (`PositionWriteRequest.seconds` is
  `u32`) with `deviceId` = korrid's device name and no revision. On a
  `conflict` it writes again with `force: true` against the revision Ossicle
  reported: the device that plays is right. When `played` is true it then
  sends `position.markPlayed {played: true}`. At most four calls.

## Check

`nix/listening-turns.sh` runs a handler through korrid's own evaluator
(`korrid::script`, in a scratch copy of Korri on aka) and performs the
requests with curl, turn by turn:

```sh
nix/listening-turns.sh ~/korri-listening-ref plugins/ossicle declaration
nix/listening-turns.sh ~/korri-listening-ref plugins/ossicle podcasts.list '{"sourceId":"@dev:ossicle"}'
```

A proof against a live Ossicle needs a copy of this folder whose
`address.ts` names that Ossicle.

Run on aka, 2026-12-09, with korrid at Korri `listening-korrid` 5057e6822
and a throwaway ossicle-server (3188f07) subscribed to NPR "Up First":

| Handler | Calls | Result |
|---|---|---|
| declaration | | `hosts` `[aka.hummingbird-lake.ts.net]`, `listening` `@dev:ossicle`; `korrid-dev-declaration` admits the folder as `@dev:ossicle` |
| `podcasts.list` | 2 | 1 podcast, 500 episodes, `coverUrl` absolute |
| `episodes.list` | 2 | 500 episodes, newest first, `format {known: "audio/mpeg"}` (one response of 720,943 bytes) |
| `release.resolve-stream` | 1 | `<base>/audio/<id>?v=<hash>`; korri-player played it and seeked in it. A release id with a scheme throws |
| `playback.report`, no position yet | 2 | accepted, `null` |
| `playback.report` after another device wrote | 3 | conflict, forced write accepted, `null` |
| `playback.report`, played | 4 | conflict, forced write, `markPlayed`, `null`; `episodes.list` then shows `{seconds: 802, played: true}` |
| unknown episode, wrong `sourceId` | | throws with the reason |

Limits: ossicle has no paging for `podcast.episodes`, so a show whose
episodes pass korrid's response bound (4 MiB for listening turns) fails.
Without a revision in korrid's report, every report after the first meets a
conflict and costs a second write; a played report uses all four calls.
