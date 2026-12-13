// Jellyfin as a watching source (Korri ADR 0123), a plugin folder for the DEV
// route. It lists movies and TV shows, gives each item's stream, and reports
// playback and the watched mark back to the server. It plays nothing: korrid
// hands the stream to a video player.
import { describe } from "./settings.ts"
import { handlers as watchingHandlers } from "./source.ts"

export const name = "jellyfin"
export const title = "Jellyfin"
export const description = "Movies and TV shows from your Jellyfin server, with your progress and watched marks kept on the server."
export const watching = { "@dev:jellyfin": { title } }
export const handlers = { ...watchingHandlers, "settings.describe": describe }
