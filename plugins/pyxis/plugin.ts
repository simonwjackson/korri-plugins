import { host } from "./address.ts"
import { music } from "./source.ts"

export const name = "pyxis"
export const title = "Pyxis"
export const hosts = [host]
export const credentialHost = host
export const listening = { "@dev:pyxis": { title } }
export const handlers = music
