# Pyxis (listening source)

`@simonwjackson:pyxis` exposes saved albums and their tracks. It does not
play music, start a pyxis session, search the catalog or manage the queue.
This is a dev folder (ADR 0107 and 0114), not a published package. With a
Korri checkout that supports slice 2:

```sh
nix run .#korri-plugin-dev -- ~/code/sandbox/korri-personal-plugins/plugins/pyxis --host <device>
```

Set the credential on that device with `korri plugins credential set
@dev:pyxis api-token --credential-stdin` from a private input. Use a scoped
**API** token with `account:read`, `library:read`, `listen:read` and
`listen:write`. Never put it in this folder. `address.ts` sets one HTTPS
origin. Each RPC and each stream names the token as
`authorization: Bearer {credential:api-token}` (Korri ADR 0117); korrid puts
the value in over HTTPS to pyxis only, and gives the stream's headers to the
trusted player only.

| Handler | Pyxis v4 | Result |
|---|---|---|
| `albums.list` | `library.albums.query` (optional cursor) | Album heads with track counts and the next cursor if present |
| `tracks.list` | Same query, initially artist + title, then cursor only | Tracks of the exact album ID in library order. A missing album is an error. |
| `release.resolve-stream` | No RPC | `/stream/<track id>` at the configured origin, with the credential header by name; no token or guessed MIME |
| `history.list` | `listen.history.list` | Track and optional album IDs, newest first |
| `playback.report` | `listen.events.append` | `null` for the one accepted play or an identical replay |

`rpc.ts` reads the v4 envelope (`services/pyxis/src/rpc/contract.rs`, pyxis
484fac2). The turn uses a JSON POST and `x-pyxis-contract: pyxis-rpc-v4`.
`source.ts` maps `known` to the **contentType**, not the format label, and
`atFetch` to a release whose MIME is determined by the GET. `unavailable`
and `unrecorded` tracks remain visible with no release. An older live v4
server omits `playableFormat` altogether: defer to the GET only for that
absent key, never for an unrecognized status. A large album or a query that
needs too many turns fails; it is not truncated.

## Checks (on a build host)

```sh
timeout 60 node --test nix/pyxis.test.ts
timeout 60 tsc --strict --noEmit --target es2022 --module preserve --allowImportingTsExtensions plugins/pyxis/plugin.ts
```

`nix/listening-eval.rs` is a scratch korrid example, like the ossicle turns
bench. Copy it as `services/korrid/examples/listening_eval.rs` in a scratch
Korri tree with its normal dependencies. `listening_eval <folder> <handler>`
reads one JSON input on stdin (including all responses) and writes one JSON
result. It holds no credential and makes no HTTP request. `declaration`
evaluates only the exports. For a live proof the driver must keep the key
outside that process and restrict the authenticated POST to the exact RPC
URL, with no redirects. A reporting proof writes to the account; obtain
permission separately.

On aka, korrid afd9d8eb8 evaluated this folder against the live library:
370 albums in 8 pages, 54 history rows, and all 4 tracks of the selected
album. Two of its stream routes played in the native player. One approved
heard event was accepted; its identical replay was a duplicate, and the
reported track became the history head. No cover bytes were fetched.
