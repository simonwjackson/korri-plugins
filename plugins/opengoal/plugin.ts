import type {
  PluginLaunchInput,
  PluginLaunchOutput,
} from "../../contracts/generated/korrid"

export const name = "opengoal"
export const title = "Jak and Daxter trilogy"
export const description =
  "Runs OpenGOAL with matching native game data prepared off-device from your own PS2 discs."

// Core ADR 0107: the folder's one program, built by program.nix; each
// reference is <program>/<path key>.
export const programs = {
  "opengoal": {
    nix: { flake: "../..#korri-opengoal-program" },
    paths: {
      "opengoal": "bin/opengoal",
    },
  },
}

// Actual out/<game>/iso/GAME.CGO files emitted by OpenGOAL 0.3.8 for each
// instruction set. These are not ISO or complete-directory identities. One
// folder serves both systems, so each runner accepts both instruction sets'
// data; a device holds only data prepared for its own.
const bySystem = {
  "x86_64-linux": {
    jak1: ["sha256:3cda4bc7f551a51d2fa9c4d5949549237ea846ce4851437403dbe91548a52807"],
    jak2: [
      // USA v1.00, then Jak II: Renegade Europe/Australia.
      "sha256:6a673c9cf1e7aee115e82be459b1348fd1981fef49086569aae67a2a64c4cc14",
      "sha256:a8c829303340a1c572252e408f0730e2495d84505cdfcd94b3e34167fd9a6ad8",
    ],
    jak3: ["sha256:442becdbf74aa11fe046e76c243b7ce0122d924593f6e20682ff06ae5dacd4f5"],
  },
  "aarch64-linux": {
    jak1: ["sha256:6c838d001de990273431c2e2bdc900052a6637e91d3c64bb625e5965a0f0084b"],
    jak2: [
      "sha256:d877c28cfa48074a7a6e02b81c67c38b70f27f8b0be9922642cf12c13bf055f6",
      "sha256:65fe7daca4265a29e6308d1c5f089c488a1ce67ce1360dcc41a0142215de1b03",
    ],
    jak3: ["sha256:7280fce6003568d10b36cc26cb7cac13a545959e44353b7bbe1bd1a73eadb58a"],
  },
}
const releases = {
  jak1: [...bySystem["x86_64-linux"].jak1, ...bySystem["aarch64-linux"].jak1],
  jak2: [...bySystem["x86_64-linux"].jak2, ...bySystem["aarch64-linux"].jak2],
  jak3: [...bySystem["x86_64-linux"].jak3, ...bySystem["aarch64-linux"].jak3],
}

export const runners = {
  jak1: {
    program: "opengoal/opengoal",
    releases: releases.jak1,
  },
  jak2: {
    program: "opengoal/opengoal",
    releases: releases.jak2,
  },
  jak3: {
    program: "opengoal/opengoal",
    releases: releases.jak3,
  },
}

// Paths are relative to the Korri account root. Each installation keeps its
// complete prepared tree; Renegade uses the Jak II runner but a separate tree.
export const games = {
  jak1: {
    title: "Jak and Daxter: The Precursor Legacy",
    releases: {
      prepared: {
        system: "ps2",
        hashes: releases.jak1,
        file: "opengoal/jak1/out/jak1/iso/GAME.CGO",
      },
    },
  },
  jak2: {
    title: "Jak II",
    releases: {
      prepared: {
        system: "ps2",
        hashes: [releases.jak2[0]],
        file: "opengoal/jak2/out/jak2/iso/GAME.CGO",
      },
      renegade: {
        system: "ps2",
        hashes: [releases.jak2[1]],
        file: "opengoal/jak2-renegade/out/jak2/iso/GAME.CGO",
      },
    },
  },
  jak3: {
    title: "Jak 3",
    releases: {
      prepared: {
        system: "ps2",
        hashes: releases.jak3,
        file: "opengoal/jak3/out/jak3/iso/GAME.CGO",
      },
    },
  },
}

function prepareLaunch(input: PluginLaunchInput): PluginLaunchOutput {
  // Provider-ref routes carry no file. This runner always loads one.
  const contentPath = input.contentPath
  if (contentPath === undefined) {
    throw new Error("Jak and Daxter trilogy requires a content file")
  }
  if (input.corePath !== undefined) {
    throw new Error("OpenGOAL is a native engine and loads no emulator core")
  }
  if (
    input.overrides?.config !== undefined ||
    Object.keys(input.overrides?.settings ?? {}).length > 0
  ) {
    throw new Error("Configure OpenGOAL through its native game settings")
  }
  const game = (Object.keys(runners) as Array<keyof typeof runners>).find(
    (candidate) => `@simonwjackson:opengoal/${candidate}` === input.runnerId,
  )
  if (game === undefined) {
    throw new Error("Unknown OpenGOAL runner")
  }
  const suffix = `/out/${game}/iso/GAME.CGO`
  const segments = contentPath.split("/")
  if (
    !contentPath.startsWith("/") ||
    !contentPath.endsWith(suffix) ||
    segments.includes(".") ||
    segments.includes("..")
  ) {
    throw new Error(`Select ${suffix} inside a complete OpenGOAL 0.3.8 prepared data directory`)
  }
  const data = contentPath.slice(0, -suffix.length) || "/"
  return {
    command: input.program,
    args: ["--game", game, "--proj-path", data],
  }
}

export const handlers = {
  "launch.prepare": prepareLaunch,
}
