// Prints nix/jellyfin-cases.ts as JSON, for nix/watching-eval.rs.
import { cases, failures } from "./jellyfin-cases.ts"

console.log(JSON.stringify({ cases, failures }))
