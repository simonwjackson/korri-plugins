#!/usr/bin/env bash
# Runs the ossicle plugin's listening handlers through korrid's evaluator, on
# aka (a build host), never on a target device.
#
# Usage: listening-turns.sh <korri-copy> <plugin-folder> <operation|declaration> ['<input json>']
#   <korri-copy>: a scratch copy of Korri (services/korrid, services/inputd,
#   contracts, packages, and services/korrid/.cache/proseql linked as
#   services/korrid/proseql-source.nix does). The script adds
#   nix/listening-turns.rs to it as an example; the copy is not a Korri checkout.
set -euo pipefail
# The toolchain from the nixpkgs Korri's plugins pin. (A Nix shebang line
# naming five installables passes the kernel's 256-byte limit.)
nixpkgs=github:NixOS/nixpkgs/02c087f3fe673c9e317f206a627cb6b910336dbe
if [[ -z "${LISTENING_TURNS_SHELL:-}" ]]; then
  exec env LISTENING_TURNS_SHELL=1 nix shell "$nixpkgs#cargo" "$nixpkgs#rustc" "$nixpkgs#clang" \
    "$nixpkgs#curl" "$nixpkgs#jq" --command "$0" "$@"
fi
here=$(cd "$(dirname "$0")" && pwd)
korri=$1 folder=$(realpath "$2")
shift 2
crate="$korri/services/korrid"
cp "$here/listening-turns.rs" "$crate/examples/listening_turns.rs"
# rquickjs-sys runs bindgen, as services/korrid/package.nix provides for.
LIBCLANG_PATH="$(nix build --no-link --print-out-paths "$nixpkgs#llvmPackages.libclang.lib")/lib"
export LIBCLANG_PATH
cd "$crate"
timeout 3600 cargo build --quiet --example listening_turns 2>&1 | grep -E '^(error|warning: unused)' -A5 | head -40 || true
exec timeout 120 "$crate/target/debug/examples/listening_turns" "$folder" "$@"
