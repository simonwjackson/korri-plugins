#!/usr/bin/env bash
# The live check of plugins/jellyfin: every watching handler, turn by turn,
# against a real Jellyfin server through korrid's own evaluator and
# admission (nix/watching-eval.sh, mode `live`). Run it on a build host
# (aka) that holds a Git copy of Korri at feat/watching-korrid or later.
#
# Usage: jellyfin-live.sh <korri-copy> <server address> [--write] [--write-played]
#   <server address>: https://<DNS name>[:port][/path], as set on a device.
#   The token is read from ~/.config/korri-proof/jellyfin-access-token
#   (override with JELLYFIN_TOKEN_FILE). It is put into a request only when
#   curl sends it, on curl's standard input; it is never an argument and
#   never printed.
#   Without a flag nothing is written to the account. --write marks one
#   watched and one unwatched movie with the mark each already has and
#   reports the first Continue watching item at its own position.
#   --write-played reports a watched movie as played to its end.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
if [[ $# -lt 2 ]]; then
  sed -n '2,17p' "$0" >&2
  exit 2
fi
korri=$1 address=$2
shift 2
token=${JELLYFIN_TOKEN_FILE:-$HOME/.config/korri-proof/jellyfin-access-token}
if [[ ! -s $token ]]; then
  echo "jellyfin-live.sh: no token in $token" >&2
  exit 2
fi
exec "$here/watching-eval.sh" "$korri" "$here/../plugins/jellyfin" live "$address" "$token" "$@"
