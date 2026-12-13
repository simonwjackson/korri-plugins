// The plugin's own settings (Korri ADR 0123, SCRIPTING.md "Source
// settings"): set at the device place, passed to every handler as
// `settings.plugin`.
import { ADDRESS_KEY } from "./address.ts"

export function describe() {
  return {
    revision: "1",
    schema: {
      type: "object",
      properties: {
        [ADDRESS_KEY]: {
          type: "string",
          title: "Server address",
          description: "Your Jellyfin server's web address, as https://name or https://name:port. It must start with https:// and use a name, not a number address.",
          "x-korri-scope": "device",
        },
      },
    },
  }
}
