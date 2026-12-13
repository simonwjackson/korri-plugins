# Jellyfin (watching source)

`jellyfin` lists the movies and TV shows on your Jellyfin server for Korri's
watching session (Korri ADR 0123). It gives the address of each item's
video, and it sends your progress and watched marks back to the server.
It plays nothing: korrid gives the stream to a video player.

This is a plugin folder for the DEV route (Korri ADR 0107). There is no
package. From a Korri checkout that has watching (`feat/watching-korrid`):

```sh
nix run .#korri-plugin-dev -- ~/code/sandbox/korri-personal-plugins/plugins/jellyfin --host <device>
```

It loads as `@dev:jellyfin`. Its watching source is `@dev:jellyfin`.

## Set it up on a device

The plugin needs two things on each device. Neither is in this folder.

**1. The server address.** This is a device setting of the plugin, named
`address`. Write the server's base address, for example
`https://jellyfin.example.org` or `https://jellyfin.example.org:8920`. Add
a path if your server has a base path (`https://example.org/jellyfin`).

- On the device: open the device settings page. The plugin's group,
  "Jellyfin", shows the line "Applies to listening and watching on this
  device". Set "Server address" there.
- With the Korri CLI:

  ```sh
  korri launch-settings set --runner @dev:jellyfin/default plugin.address=https://jellyfin.example.org
  ```

  This is the device-place settings write that SCRIPTING.md ("Source
  settings") gives: place `{ layer: Device, scope: Runner("@dev:jellyfin/default") }`,
  path `plugin.address`. korrid keeps the value in `device.yaml` in the
  plugin's runner bucket. The command line comes from the CLI's source
  (`clients/cli/src/launch_settings.rs`); it has not been run against a
  device with this plugin.

The address must start with `https://` and use a DNS name, not an IP
address. korrid sends the token only over HTTPS, and a source reaches a
server only through a DNS name. Without an address, or with an address
that breaks these rules, every handler fails with a message that says so.
The plugin never guesses an address.

**2. The token.** The plugin signs in as you with a Jellyfin user token
(make one with Quick Connect). Its credential name is `access-token`. Put
it on the device from a private input; never type it on a command line:

```sh
korri plugins credential set <PLUGIN_ID> access-token --credential-stdin
```

`<PLUGIN_ID>` is `@dev:jellyfin` for the DEV route, or the installed plugin
id for a persistent folder. Every request and every stream names the token
as `authorization: MediaBrowser Token="{credential:access-token}"`. korrid
puts the value in when it sends the request. This folder never sees it.

## Files

| File | Holds |
|---|---|
| `plugin.ts` | identity, the `watching` export and the handler map |
| `address.ts` | reads and checks `settings.plugin.address` |
| `settings.ts` | `settings.describe`: the `address` setting |
| `source.ts` | the handlers |
| `records.ts` | Jellyfin's items to Korri's movies, shows, seasons and episodes |
| `http.ts` | the requests, the credential header, and reading the answers |
| `movies.ts` | `movies.list` and `search`: movies read per movies library |
| `wire.ts` | the Jellyfin fields read (OpenAPI 10.11.6) and Korri's result shapes |

## Handlers

Each handler is a request turn (Korri ADR 0016). It returns the requests it
needs; korrid sends them and calls it again with the answers. Requests use
GET and POST only.

| Handler | Jellyfin | Result |
|---|---|---|
| `movies.list {cursor?}` | `GET /UserViews`, then for one view whose `CollectionType` is `movies`: `GET /Items?parentId={view}&includeItemTypes=Movie&sortBy=SortName&fields=Overview&enableImageTypes=Primary&imageTypeLimit=1&startIndex=&limit=200` (not recursive) | `{ movies, cursor? }` |
| `shows.list {cursor?}` | the same with `Series` | `{ shows, cursor? }` |
| `seasons.list {showId}` | `GET /Shows/{id}/Seasons` | `[{ id, showId, title, seasonNumber? }]` |
| `episodes.list {showId}` | `GET /Shows/{id}/Episodes?fields=Overview&enableImageTypes=Primary&imageTypeLimit=1` | every season's episodes, in the server's order |
| `resume.list` | `GET /UserItems/Resume?mediaTypes=Video&includeItemTypes=Movie,Episode&fields=Overview&enableImageTypes=Primary&imageTypeLimit=1` | `[{ kind: "movie", movie } \| { kind: "episode", episode, showTitle }]`, in the server's order (latest first) |
| `search {text}` | turn 1: `GET /UserViews` and `GET /Items?searchTerm=&includeItemTypes=Series&recursive=true&limit=50&fields=Overview&enableImageTypes=Primary&imageTypeLimit=1`; turn 2: each movies view listed as above, without paging | `{ movies, shows }`: shows as the server finds them; movies whose title holds the text, case-insensitive, at most 50 |
| `release.resolve-stream {releaseId}` | none | `{ url: <address>/Videos/{id}/stream?static=true, headers: { authorization } }` |
| `played.set {itemId, played}` | true: `POST /UserPlayedItems/{id}`; false: `POST /UserItems/{id}/UserData` with `{"Played": false}` | `null` |
| `playback.report {movieId \| episodeId, seconds, played, deviceName}` | `POST /Sessions/Playing/Progress` with `ItemId`, `PositionTicks`, `CanSeek: true`, `PlayMethod: "DirectPlay"`; then `POST /Sessions/Playing/Stopped` with `ItemId`, `PositionTicks` when `played` is true | `null` |
| `settings.describe` | none | the `address` setting, `x-korri-scope: device` |

- The `shows.list` cursor is the next page's `StartIndex` as text. The
  `movies.list` cursor is `<view id>:<StartIndex>`. There is a next page
  while `StartIndex` plus the items on the page is less than
  `TotalRecordCount`; after a library's last page the cursor names the
  next movies library at 0. An empty page ends a library. A cursor whose
  library is gone fails.

### Why movies are read per library

On the owner's server (10.11.6, measured 2026-12-13) a recursive
`/Items?includeItemTypes=Movie` returns no movies, also under the library's
id, and a recursive `searchTerm` finds no movie: the movies have
`ParentId: null`. Listed directly under the movies view of `/UserViews`
(not recursive), the server gives every movie, but it ignores `searchTerm`
there. Shows are found recursively as usual. So the movie and the show
queries stay apart: movies come from each movies view, and `search` asks
the server for shows only and matches movie titles itself, from those
listings. This also works on a server that does index movies recursively.
Costs: a movie in a sub-folder of a library is not listed (the listing is
not recursive); search reads every movie of every movies library (at most
8 libraries, one turn), so a very large library can pass korrid's 4 MiB
input bound and fail the search; titles match as plain text, not as the
server's search would (no other fields, no fuzzy match).
- Ticks ÷ 10,000,000 = seconds. `durationSeconds` is `RunTimeTicks`;
  `position` is `UserData.PlaybackPositionTicks` and `UserData.Played`.
- `coverUrl` is `<address>/Items/{id}/Images/Primary?tag={tag}` from the
  item's own `ImageTags.Primary`. The image route needs no credential;
  korrid fetches it without one. An item without a Primary image has no
  `coverUrl`.
- Each movie and episode has one release, `{ id: <item id>, audio: false,
  format: "atFetch" }`. The original file plays (ADR 0123, point 6).
- `seasonNumber` and `episodeNumber` are left out when the server's number
  is missing, negative or not whole. An episode without `SeasonId` or
  `SeriesId` fails the read; Korri's episode needs both.
- `resume.list` leaves out an item that is neither a movie nor an episode.
- HTTP 401 and 403 throw `credentialUnauthorized`. 404 throws "not found".
  Errors never carry the server's text.
- `playback.report` does not send `deviceName`: the token's device record
  names the device to the server.

## Checks (on a build host, never on a device)

```sh
timeout 120 node --test nix/jellyfin.test.ts
timeout 120 tsc --strict --noEmit --target es2022 --module preserve --allowImportingTsExtensions plugins/jellyfin/plugin.ts
node nix/jellyfin-cases-json.ts > cases.json
nix/watching-eval.sh <korri-copy> plugins/jellyfin declaration
nix/watching-eval.sh <korri-copy> plugins/jellyfin cases cases.json
```

`nix/jellyfin-cases.ts` holds every handler's turns with invented data,
shaped as the server's OpenAPI document (10.11.6) gives them. The Node
tests run them; `nix/watching-eval.sh` runs them through korrid's own
evaluator and korrid's own admission types (`watching/source.rs`), in a Git
copy of Korri at `feat/watching-korrid`. The script adds an example to that
copy and makes korrid's `call_listening_operation` public there, so the
example uses the same call and result budget as korrid's watching turns.

## Live check

`nix/jellyfin-live.sh` drives every handler against a real server, turn by
turn, through the same evaluator. Run it on a build host:

```sh
nix/jellyfin-live.sh <korri-copy> https://<server name> [--write] [--write-played]
```

It reads the token from `~/.config/korri-proof/jellyfin-access-token`
(or `JELLYFIN_TOKEN_FILE`). It puts the token into a request only when curl
sends it, on curl's standard input, only over HTTPS to the address's host,
and it prints no token. Without a flag it writes nothing to the account.
`--write` sets the watched mark that one watched and one unwatched movie
already have, and reports the first Continue watching item at its own
position. `--write-played` also reports a watched movie as played to its
end.

On aka, 2026-12-13, korrid `feat/watching-korrid` e951b80cc: the
declaration was admitted as `@dev:jellyfin` with both families and the
`address` setting; 24 of 24 cases passed through korrid's evaluator and
admission. The live check with the owner's Quick Connect token
(`--write --write-played`) passed every handler and printed no token:

| Handler | Calls | Live result |
|---|---|---|
| `movies.list` | 3 | 9 movies, 1 page |
| `shows.list` | 2 | 20 shows, 1 page |
| `seasons.list`, `episodes.list` (first show) | 2, 2 | 1 season, 3 episodes |
| `resume.list` | 2 | 6 rows |
| `search` (first movie's title, in capitals) | 3 | 1 movie, 0 shows |
| `search` (first show's title, in capitals) | 3 | 0 movies, 1 show |
| `release.resolve-stream` | 1 | range request: HTTP 206, `video/x-matroska`; the cover without a credential: HTTP 200, `image/jpeg` |
| `played.set` true, false | 2, 2 | accepted, on movies that already had that mark |
| `playback.report`, progress | 2 | accepted; the server then had the reported position (it was the item's own) |
| `playback.report`, played | 3 | Progress and Stopped accepted, on a movie already watched |

### Still not confirmed

- that `POST /UserItems/{id}/UserData` with `{"Played": false}` clears a
  mark that is set (the live check sends each mark the item already has);
- that a Progress report moves the stored position (it reported the
  position the server already had), and that Stopped near the end marks an
  unwatched item watched (the server's own rule);
- what the server's dashboard shows for these sessions.

A pause is not reported as a pause: korrid's report has no paused state, so
the plugin sends no `IsPaused`. The server shows the item as playing until
the next report. The plugin sends `Stopped` only when `played` is true, so
after Stop in Korri the server may keep the session as playing until it
times out.

## Music and podcasts

This plugin does not offer music or podcasts from Jellyfin. It has no
export, no handler and no file for them. The owner's music comes from
[pyxis](../pyxis/README.md) and the podcasts from
[ossicle](../ossicle/README.md); a second source for the same things is not
needed (Korri ADR 0123). This section is the placeholder for them.
