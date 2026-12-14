import type {
  PluginLaunchInput,
  PluginLaunchOutput,
} from "../../contracts/generated/korrid"

// Dennis Engelhard's Mega Man Rock N Roll, public Linux 1.3 build: Godot
// 2.1.4 with an x86_64 executable. korrid downloads the ZIP as the artifact
// `game` and the game's release names `data.pck` in its ready directory
// (ADR 0013). The runner plays `data.pck` with a native Godot 2.1.4 runtime
// that plugin.nix builds from source; the ZIP's x86_64 executable never runs.
export const name = "mega-man-rock-n-roll"
export const title = "Mega Man Rock N Roll"
export const description =
  "Public Linux 1.3 ZIP for Dennis Engelhard's Mega Man Rock N Roll."

// Core ADR 0107: the folder's one program, built by program.nix; each
// reference is <program>/<path key>.
export const programs = {
  "mega-man-rock-n-roll": {
    nix: { flake: "../..#korri-mega-man-rock-n-roll-program" },
    paths: {
      "game-unpack": "bin/game-unpack",
      "godot-launch": "bin/godot-launch",
    },
  },
}

// The release identity: the SHA-256 of `data.pck`, not of the ZIP (ADR 0013).
const dataPck =
  "sha256:eb6fc0155b1996c5fcc5b42d6ec3f9c3aea4ba1e9aca5389cd7da8070310bd41"

// `bytes` is the size of the file downloaded on 2026-10-17 and 2026-10-20.
// korrid downloads and verifies it, then runs `game-unpack`, which extracts
// it and requires `data.pck` and `MegaMan_RocknRoll`.
export const artifacts = {
  game: {
    version: "1.3",
    files: [
      {
        url: "https://dennisengelhard.com/wp-content/uploads/2021/01/megaman_rocknroll_linux_1.3.zip",
        sha256: "sha256:af916d57c169ef9b964457f60638c553a6dd7e623cd4fca0c1d828c40919abd9",
        bytes: 97511960,
      },
    ],
    unpack: "mega-man-rock-n-roll/game-unpack",
  },
}

export const games = {
  "mega-man-rock-n-roll": {
    title: "Mega Man Rock N Roll",
    releases: {
      "1.3": {
        hashes: [dataPck],
        artifacts: ["game"],
        file: { artifact: "game", path: "data.pck" },
      },
    },
  },
}

// No system: the runner accepts the release by its hash.
export const runners = {
  godot: {
    program: "mega-man-rock-n-roll/godot-launch",
    releases: [dataPck],
  },
}

function prepareLaunch(input: PluginLaunchInput): PluginLaunchOutput {
  if (!input.contentPath) {
    throw new Error("Mega Man Rock N Roll requires a content path")
  }
  if (input.corePath !== undefined) {
    throw new Error("Mega Man Rock N Roll is a whole game and loads no core")
  }
  const overrides = input.overrides
  if (overrides?.config !== undefined) {
    throw new Error("Mega Man Rock N Roll takes no raw config override")
  }
  if (
    overrides?.settings !== undefined &&
    Object.keys(overrides.settings).length > 0
  ) {
    throw new Error("Mega Man Rock N Roll runner does not implement typed settings")
  }
  // The content path is `data.pck`; the launcher runs from its directory.
  if (!input.contentPath.startsWith("/")) {
    throw new Error("Mega Man Rock N Roll requires an absolute content path")
  }
  const gameDirectory =
    input.contentPath.slice(0, input.contentPath.lastIndexOf("/")) || "/"
  // Godot keeps settings and saves under ~/.godot/app_userdata/Megaman_RnR.
  const home = `${input.accountRoot}/mega-man-rock-n-roll`
  return {
    command: input.program,
    args: [input.contentPath],
    env: { HOME: home },
    cwd: gameDirectory,
    directories: [home],
    envUnset: [],
  }
}

export const handlers = {
  "launch.prepare": prepareLaunch,
}
