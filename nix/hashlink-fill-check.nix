# The @simonwjackson:hashlink-fill plugin folder (Core ADR 0107): korrid
# admits it as a device does (`korrid-dev-declaration`), plugin.ts
# type-checks, and its compose handler wraps Steam with the `hashlink`
# program.
{
  pkgs,
  program,
  contract,
  # Core's korrid.ts imports its generated ./surface and ./settings treaties.
  surface,
  settings,
  devDeclaration,
}:
let
  folder = pkgs.lib.fileset.toSource {
    root = ../plugins/hashlink-fill;
    fileset = ../plugins/hashlink-fill/plugin.ts;
  };
  contractSource = builtins.path {
    path = contract;
    name = "korrid.ts";
  };
  tsconfig = pkgs.writeText "hashlink-fill-plugin-tsconfig.json" (
    builtins.toJSON {
      compilerOptions = {
        target = "ES2022";
        module = "ESNext";
        moduleResolution = "Bundler";
        strict = true;
        noEmit = true;
        skipLibCheck = true;
      };
      include = [ "plugins/hashlink-fill/plugin.ts" ];
    }
  );
in
pkgs.runCommand "korri-hashlink-fill-plugin-check"
  {
    nativeBuildInputs = [
      pkgs.bun
      pkgs.typescript
    ];
  }
  ''
    id=$(${pkgs.lib.getExe devDeclaration} --namespace @simonwjackson ${folder} plugin.ts)
    test "$id" = "@simonwjackson:hashlink-fill"
    mkdir -p work/plugins/hashlink-fill work/contracts/generated work/nix
    cp ${folder}/plugin.ts work/plugins/hashlink-fill/plugin.ts
    cp ${contractSource} work/contracts/generated/korrid.ts
    cp ${surface} work/contracts/generated/surface.ts
    cp ${settings} work/contracts/generated/settings.ts
    cp ${./hashlink-fill-check.ts} work/nix/hashlink-fill-check.ts
    cp ${tsconfig} work/tsconfig.json
    cd work
    tsc --project tsconfig.json
    bun nix/hashlink-fill-check.ts ${program}
    touch "$out"
  ''
