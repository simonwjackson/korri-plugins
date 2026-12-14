# A per-game plugin folder (Core ADR 0107): korrid admits it as a device
# does (`korrid-dev-declaration`), plugin.ts type-checks against the Core
# contract, its plugin.test.ts passes when it has one, and every path its
# program names exists and runs in the built program.
{
  pkgs,
  name,
  program,
  contract,
  # Core's korrid.ts imports its generated ./surface and ./settings treaties.
  surface,
  settings,
  devDeclaration,
}:
let
  root = ../plugins + "/${name}";
  folder = pkgs.lib.fileset.toSource {
    inherit root;
    fileset = pkgs.lib.fileset.fileFilter (file: file.hasExt "ts") root;
  };
  contractSource = builtins.path {
    path = contract;
    name = "korrid.ts";
  };
in
pkgs.runCommand "korri-${name}-folder-check"
  {
    nativeBuildInputs = [
      pkgs.bun
      pkgs.typescript
      pkgs.jq
    ];
  }
  ''
    id=$(${pkgs.lib.getExe devDeclaration} --namespace @simonwjackson ${folder} plugin.ts)
    test "$id" = "@simonwjackson:${name}"
    mkdir -p work/plugins/${name} work/contracts/generated
    cp -r ${folder}/. work/plugins/${name}/
    chmod -R u+w work
    cp ${contractSource} work/contracts/generated/korrid.ts
    cp ${surface} work/contracts/generated/surface.ts
    cp ${settings} work/contracts/generated/settings.ts
    cd work
    tsc --noEmit --strict --skipLibCheck --target ES2022 --module ESNext \
      --moduleResolution Bundler plugins/${name}/plugin.ts
    if [ -f plugins/${name}/plugin.test.ts ]; then
      (cd plugins/${name} && HOME="$TMPDIR" bun test plugin.test.ts)
    fi
    cat > paths.ts <<'EOF'
    import { programs } from "./plugins/${name}/plugin"
    console.log(JSON.stringify(programs))
    EOF
    HOME="$TMPDIR" bun paths.ts > programs.json
    test "$(jq -r 'keys | join(" ")' programs.json)" = "${name}"
    for path in $(jq -r '.["${name}"].paths[]' programs.json); do
      test -x "${program}/$path" || { echo "${program}/$path does not run" >&2; exit 1; }
    done
    touch "$out"
  ''
