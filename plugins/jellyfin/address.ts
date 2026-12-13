// The server's base address is a device setting (Korri ADR 0123), never part
// of this folder: korrid passes it to every handler as
// `settings.plugin.address`. A missing or invalid address is a failure; the
// plugin never guesses one.
//
// Why HTTPS and a DNS name: korrid puts the credential into a header only
// over HTTPS (ADR 0117), and a source's turns reach a host only through a
// DNS name, never an IP literal (SCRIPTING.md, "Listening sources").
const ADDRESS = /^https:\/\/([a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*)(?::\d{1,5})?(\/[^\s?#]*)?$/i

export const ADDRESS_KEY = "address"

export function serverBase(settings: unknown): string {
  const plugin = (settings as { plugin?: Record<string, unknown> } | null)?.plugin
  const value = plugin?.[ADDRESS_KEY]
  if (value === undefined || value === "") {
    throw new Error("jellyfin: set the server address in this device's settings (plugin.address)")
  }
  const match = typeof value === "string" ? ADDRESS.exec(value) : null
  // An all-digit last label is an IPv4 literal.
  if (!match || /(^|\.)\d+$/.test(match[1])) {
    throw new Error("jellyfin: the server address must be https://<DNS name>[:port][/path]")
  }
  return (value as string).replace(/\/+$/, "")
}
