import type {
  PluginLaunchInput,
  PluginLaunchOutput,
} from "../../contracts/generated/korrid"

export const name = "2ship"
export const title = "2 Ship 2 Harkinian"
export const description =
  "Runs Majora's Mask natively from your own supported Nintendo 64 ROM."

// Core ADR 0107: the folder's one program, built by program.nix; each
// reference is <program>/<path key>.
export const programs = {
  "2ship": {
    nix: { flake: "../..#korri-2ship-program" },
    paths: {
      "2ship": "bin/2ship",
    },
  },
}

export const systems = {
  n64: {
    title: "Nintendo 64",
    content: { extensions: ["n64", "z64", "v64"] },
  },
}

export const runners = {
  "2ship": {
    program: "2ship/2ship",
    releases: [
      // Owner's NTSC-U 1.0 dump, 32 MiB. Original bytes and big-endian form.
      "sha256:8dc31559174f958a938ab7eccb25dd310a4167f98cb68a521181f4653b684431",
      "sha256:efb1365b3ae362604514c0f9a1a2d11f5dc8688ba5be660a37debf5e3be43f2b",
    ],
  },
}

export const games = {
  "majoras-mask": {
    title: "The Legend of Zelda: Majora's Mask",
    releases: {
      original: {
        system: "n64",
        hashes: runners["2ship"].releases,
      },
    },
  },
}

function prepareLaunch(input: PluginLaunchInput): PluginLaunchOutput {
  // Provider-ref routes carry no file. This runner always loads one.
  const contentPath = input.contentPath
  if (contentPath === undefined) {
    throw new Error("2 Ship 2 Harkinian requires a content file")
  }
  // Core supplies accountRoot; upstream's appShortName / SDL directory is 2ship.
  const directory = `${input.accountRoot}/2ship`
  return {
    command: input.program,
    args: [contentPath],
    cwd: directory,
    directories: [directory],
    env: { SHIP_HOME: directory },
  }
}

export const handlers = {
  "launch.prepare": prepareLaunch,
}
