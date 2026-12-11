import assert from "node:assert/strict"
import { accessSync, constants, readFileSync, readdirSync, realpathSync } from "node:fs"
import type { PluginComposeInput } from "../contracts/generated/korrid"
import { handlers, modifiers, name, programs } from "../plugins/hashlink-fill/plugin"

// The folder's `hashlink` program (Core ADR 0107); the Nix check admitted the
// folder with korrid's own evaluator.
const [program] = process.argv.slice(2)
assert(program)
const files = {
  "hashlink/patcher": `${program}/bin/hl-fill`,
  "hashlink/deadcells.json": `${program}/share/hashlink-fill/deadcells.json`,
}
assert.deepEqual(programs, {
  hashlink: {
    nix: { flake: "../..#korri-hashlink-fill-program" },
    paths: { patcher: "bin/hl-fill", "deadcells.json": "share/hashlink-fill/deadcells.json" },
  },
})
accessSync(files["hashlink/patcher"], constants.X_OK)
const fix = JSON.parse(readFileSync(files["hashlink/deadcells.json"], "utf8"))
assert.equal(fix.app, "588650")
assert.equal(fix.expected_matches, 2)
assert.equal(fix.type, "Main")
assert.equal(fix.method, "onResize")
const patcherPackage = realpathSync(files["hashlink/patcher"]).replace(/\/bin\/hl-fill$/, "")
assert(readFileSync(`${patcherPackage}/share/licenses/hl-fill/LICENSE`, "utf8").includes("TLin-Y"))
assert(readdirSync(`${patcherPackage}/share/licenses/hl-fill/dependencies`).length > 0)
assert.equal(name, "hashlink-fill")
assert.deepEqual(modifiers, { fill: {} })
assert.deepEqual(Object.keys(handlers), ["launch.compose"])
const input: PluginComposeInput = {
  modifierId: modifiers.fill.id,
  runnerId: "@korri:steam/steam",
  plan: {
    command: "/store/steam-session", args: ["588650"],
    env: { STEAM_HOME: "/account/steam '; $() #", KEEP_ME: "value" },
    envUnset: ["REMOVE_ME"], directories: ["/account/steam"], cwd: "/game",
  },
  settings: {}, config: {}, files,
}
const compose = handlers["launch.compose"]
const planBefore = JSON.stringify(input.plan)
const wrapped = {
  ...input.plan,
  command: "/nix/store/gamescope/bin/gamescope",
  args: [
    "--backend", "wayland", "--fullscreen", "--expose-wayland",
    "--output-width", "2448", "--output-height", "1848",
    "--force-composition", "--",
    "/nix/store/native-steam-session/bin/steam-session", "588650",
  ],
}
assert.deepEqual(compose({ ...input, plan: wrapped }), {
  ...wrapped,
  command: files["hashlink/patcher"],
  args: [
    "prepare", "--fix", files["hashlink/deadcells.json"],
    "--steam-home", input.plan.env?.STEAM_HOME, "--app", "588650",
    "--cache", `${input.plan.env?.STEAM_HOME}/.korri/hashlink-fill/`,
    "--", wrapped.command, ...wrapped.args,
  ],
})
assert.deepEqual(compose(input), {
  ...input.plan,
  command: files["hashlink/patcher"],
  args: [
    "prepare", "--fix", files["hashlink/deadcells.json"],
    "--steam-home", input.plan.env?.STEAM_HOME, "--app", "588650",
    "--cache", `${input.plan.env?.STEAM_HOME}/.korri/hashlink-fill/`,
    "--", input.plan.command, ...input.plan.args,
  ],
})
assert.equal(JSON.stringify(input.plan), planBefore)
assert.strictEqual(compose({ ...input, runnerId: "@simonwjackson:2ship/2ship" }), input.plan)
for (const plan of [
  { ...input.plan, args: [] },
  { ...input.plan, args: ["--backend"] },
  { ...input.plan, args: ["0"] },
  { ...input.plan, args: ["588650junk"] },
  { ...wrapped, args: ["--backend", "wayland", "--", "/bin/other", "588650"] },
  { ...wrapped, args: ["--", "/bin/steam-session"] },
  { ...input.plan, env: {} },
  { ...input.plan, env: undefined },
]) assert.strictEqual(compose({ ...input, plan }), plan)
assert.strictEqual(compose({ ...input, files: {} }), input.plan)
assert.equal(compose({ ...input, plan: { ...input.plan, args: ["123", "literal arg"] } }).args.at(-1), "literal arg")
console.log("HashLink Fill folder, program and compose checks passed")
