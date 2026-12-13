#!/usr/bin/env bash
# Runs a watching plugin folder through korrid's own evaluator, on a build
# host (aka), never on a target device.
#
# Usage: watching-eval.sh <korri-copy> <plugin-folder> declaration
#        watching-eval.sh <korri-copy> <plugin-folder> cases <cases.json>
#        watching-eval.sh <korri-copy> <plugin-folder> live <address> <token-file> [--write] [--write-played]
#   <korri-copy>: a scratch copy of Korri at branch feat/watching-korrid (or
#   later) that is a Git repository, so `nix develop <copy>#korrid` sees it.
#   The script adds nix/watching-eval.rs and nix/watching_live.rs to it as an
#   example, and makes korrid's listening/watching call (`pub(crate)`) public
#   in that copy only; the copy is not a Korri checkout.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
korri=$(realpath "$1")
folder=$(realpath "$2")
shift 2
# The example runs in the korrid crate: make a file argument absolute.
case "${1:-}" in
  cases) set -- cases "$(realpath "$2")" ;;
  live) set -- live "$2" "$(realpath "$3")" "${@:4}" ;;
esac
crate="$korri/services/korrid"
cp "$here/watching-eval.rs" "$crate/examples/watching_eval.rs"
cp "$here/watching_live.rs" "$crate/examples/watching_live.rs"
# The evaluator korrid's watching turns use (media::turns), callable from
# an example. Same function, same budget; only its visibility changes.
sed -i 's/^pub(crate) fn call_listening_operation(/pub fn call_listening_operation(/' "$crate/src/script.rs"
if ! grep -q '^pub fn call_listening_operation(' "$crate/src/script.rs"; then
  echo "watching-eval.sh: korrid has no call_listening_operation" >&2
  exit 2
fi
cd "$crate"
timeout 3600 nix develop "$korri#korrid" --command cargo build --quiet --example watching_eval
exec timeout 900 nix develop "$korri#korrid" --command cargo run --quiet --example watching_eval -- "$folder" "$@"
