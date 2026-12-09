// Ossicle as a listening source (Korri ADR 0113), a plugin folder (ADR 0107)
// for the DEV route: `nix run .#korri-plugin-dev -- plugins/ossicle` from a
// Korri checkout. It lists ossicle's podcasts and episodes, gives each
// episode's audio address, and reports playback back. It plays nothing:
// korrid hands the stream to a player (ADR 0112).
import { base as address } from "./address"
import { makeHandlers, sourceBase } from "./source"

export const name = "ossicle"
export const title = "Ossicle"
export const description = "Podcasts from your Ossicle library, with listening progress kept in Ossicle."

// A source id has a provider id's shape, `@<namespace>:<name>`, and korrid
// takes the map key as written (plugin_listening.rs); a plugin cannot read
// the namespace it loads in. This folder loads as `@dev:ossicle`. The
// handlers do not repeat it: they use the `sourceId` korrid passes.
const SOURCE_ID = "@dev:ossicle"
const { base, host } = sourceBase(address)

// DEV-ONLY export (ADR 0113): korrid reaches only these hosts for this
// plugin's turns.
export const hosts = [host]

export const listening = {
  [SOURCE_ID]: { id: SOURCE_ID, title: "Ossicle" },
}

export const handlers = makeHandlers(base)
