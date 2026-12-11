{ pkgs }:
let
  fixes = pkgs.writeTextDir "deadcells.json" (builtins.readFile ./fixes/deadcells.json);
  patcher = pkgs.rustPlatform.buildRustPackage {
    pname = "hl-fill";
    version = "0.1.0";
    src = pkgs.lib.fileset.toSource {
      root = ./.;
      fileset = pkgs.lib.fileset.unions [
        ./patcher/Cargo.toml
        ./patcher/Cargo.lock
        ./patcher/src
        ./patcher/tests
        ./fixes
        ./LICENSE
      ];
    };
    cargoRoot = "patcher";
    buildAndTestSubdir = "patcher";
    cargoLock.lockFile = ./patcher/Cargo.lock;
    postPatch = ''
      substituteInPlace patcher/tests/exec.rs \
        --replace-fail '"/bin/sh"' '"${pkgs.runtimeShell}"'
    '';
    postInstall = ''
      install -Dm644 LICENSE "$out/share/licenses/hl-fill/LICENSE"
      for crate in "$cargoDeps"/*; do
        test -d "$crate" || continue
        for notice in "$crate"/LICENSE* "$crate"/COPYING* "$crate"/COPYRIGHT*; do
          test -f "$notice" || continue
          install -Dm644 "$notice" \
            "$out/share/licenses/hl-fill/dependencies/$(basename "$crate")/$(basename "$notice")"
        done
      done
    '';
    meta = {
      description = "Fail-open, byte-exact HashLink stage fill patcher";
      license = pkgs.lib.licenses.mit;
      platforms = pkgs.lib.platforms.linux;
      mainProgram = "hl-fill";
    };
  };
in
# The `hashlink` program of the @simonwjackson:hashlink-fill plugin folder
# (Core ADR 0107): the patcher and its Dead Cells fix.
pkgs.runCommand "korri-hashlink-fill-program"
  {
    passthru = { inherit patcher; };
  }
  ''
    mkdir -p "$out/bin" "$out/share/hashlink-fill"
    ln -s ${patcher}/bin/hl-fill "$out/bin/hl-fill"
    ln -s ${fixes}/deadcells.json "$out/share/hashlink-fill/deadcells.json"
  ''
