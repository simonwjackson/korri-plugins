{
  korri,
  nixpkgs,
  flake-utils,
  signs-of-rain,
}:
flake-utils.lib.eachSystem [ "x86_64-linux" "aarch64-linux" ] (
  system:
  let
    pkgs = import nixpkgs {
      inherit system;
      config.allowUnfreePredicate =
        pkg:
        builtins.elem (nixpkgs.lib.getName pkg) [
          "2ship2harkinian"
        ];
    };
    mkPlugin = korri.lib.${system}.mkPlugin { inherit pkgs; };
    # These engines dlopen /run/opengl-driver. Use the device's Korri libc:
    # aka's Mesa needs GLIBC_ABI_GNU2_TLS, absent from our older nixpkgs.
    devicePkgs = import korri.inputs.nixpkgs {
      inherit system;
      config.allowUnfreePredicate = pkgs.config.allowUnfreePredicate;
    };
    opengoalPackages = import ../plugins/opengoal/package.nix { pkgs = devicePkgs; };
    prepareOpengoal = pkgs.writeShellApplication {
      name = "prepare-opengoal";
      text = ''
        exec ${pkgs.python3}/bin/python3 ${../plugins/opengoal/prepare.py} ${opengoalPackages.tools} "$@"
      '';
    };
    packages =
      pkgs.lib.optionalAttrs (system == "x86_64-linux") {
        # The x86 tools cross-compile either instruction set off-device.
        opengoal-tools = opengoalPackages.tools;
      }
      // {
        opengoal = opengoalPackages.runtime;
      }
      // pkgs.lib.optionalAttrs (system == "aarch64-linux") {
        korri-plugin-mega-man-arena = megaManArenaPlugin;
      };
    # Core ADR 0107: a plugin folder; its one program is built here.
    hashlinkFillProgram = import ../plugins/hashlink-fill/program.nix { inherit pkgs; };
    # Core ADR 0107: the per-game plugin folders and their programs.
    folderProgram = import ./folder-program.nix { inherit pkgs; };
    folderPrograms = {
      "2ship" = folderProgram "2ship" (
        import ../plugins/2ship/program.nix { pkgs = devicePkgs; }
      );
      mega-man-maker = folderProgram "mega-man-maker" (
        import ../plugins/mega-man-maker/program.nix { inherit pkgs; }
      );
      mega-man-rock-n-roll = folderProgram "mega-man-rock-n-roll" (
        import ../plugins/mega-man-rock-n-roll/program.nix { pkgs = devicePkgs; }
      );
      opengoal = folderProgram "opengoal" (
        import ../plugins/opengoal/program.nix { opengoalRuntime = opengoalPackages.runtime; }
      );
    };
    folderCheck =
      name:
      import ./folder-check.nix {
        inherit pkgs name;
        program = folderPrograms.${name};
        contract = korri.lib.${system}.pluginContract;
        surface = korri + "/contracts/generated/surface.ts";
        settings = korri.lib.${system}.pluginSettingsContract;
        inherit (korri.packages.${system}.korrid) devDeclaration;
      };
    smwPlugin = mkPlugin {
      publisher.namespace = "@simonwjackson";
      source = ../plugins/super-mario-world;
      plugin = _: import ../plugins/super-mario-world/plugin.nix { inherit pkgs; };
    };
    signsOfRainPackage = signs-of-rain.packages.${system}.signs-of-rain;
    signsOfRainPlugin = mkPlugin {
      publisher.namespace = "@simonwjackson";
      source = import ../plugins/signs-of-rain/source.nix {
        inherit pkgs signsOfRainPackage;
      };
      plugin = _: import ../plugins/signs-of-rain/plugin.nix { inherit signsOfRainPackage; };
    };
    # The ZIP is a korrid-downloaded artifact (Korri ADR 0013), not in the
    # closure. Its runner needs @korri:proton's Proton-CachyOS, an arm64-only
    # build, so the plugin exists for aarch64-linux only.
    megaManArenaPlugin = mkPlugin {
      publisher.namespace = "@simonwjackson";
      source = pkgs.lib.fileset.toSource {
        root = ../plugins/mega-man-arena;
        fileset = ../plugins/mega-man-arena/plugin.ts;
      };
      plugin = _: import ../plugins/mega-man-arena/plugin.nix { inherit pkgs; };
    };
    # The engines use the Sustainable Use License. Keep permission scoped to
    # these two packages instead of enabling every unfree dependency.
    falloutPkgs = import nixpkgs {
      inherit system;
      config.allowUnfreePredicate =
        pkg:
        builtins.elem (pkgs.lib.getName pkg) [
          "fallout-ce"
          "fallout2-ce"
        ];
    };
    fallout1Plugin = mkPlugin {
      publisher.namespace = "@simonwjackson";
      source = ../plugins/fallout1-ce;
      plugin = _: import ../plugins/fallout1-ce/plugin.nix { pkgs = falloutPkgs; };
    };
    fallout2Plugin = mkPlugin {
      publisher.namespace = "@simonwjackson";
      source = ../plugins/fallout2-ce;
      plugin = _: import ../plugins/fallout2-ce/plugin.nix { pkgs = falloutPkgs; };
    };
    falloutCheck =
      name: program: package:
      import ./fallout-check.nix {
        inherit
          pkgs
          package
          name
          program
          ;
        contract = korri.lib.${system}.pluginContract;
        hostPackage = korri.packages.${system}.korri-plugin-host;
        korridPackage = korri.packages.${system}.korrid;
      };
    verifySmw = pkgs.writeShellApplication {
      name = "verify-smw";
      text = ''
        exec ${pkgs.python3}/bin/python3 ${./smw-runtime-check.py} \
          ${smwPlugin} ${korri.packages.${system}.korrid}/bin/korrid "$@"
      '';
    };
    zquestMidiProof = import ./zquest-midi-proof.nix { inherit pkgs; };
    help = pkgs.writeShellApplication {
      name = "korri-plugins-help";
      text = ''
        printf '%s\n' \
          'Run on a build machine, not a target device:' \
          'Super Mario World supports x86_64 and aarch64 Linux:' \
          '  nix build --no-link .#korri-plugin-super-mario-world' \
          '  nix build --no-link .#checks.x86_64-linux.korri-super-mario-world-plugin' \
          '  nix build --no-link .#checks.aarch64-linux.korri-super-mario-world-plugin' \
          '  nix run .#verify-smw -- /path/to/owned/USA-ROM.smc  # optional, temporary assets only' \
          'Signs of Rain has x86_64-linux and aarch64-linux package targets:' \
          '  nix build --no-link --option builders "" --option post-build-hook "" .#korri-plugin-signs-of-rain' \
          '  nix build --no-link --option builders "" --option post-build-hook "" .#checks.${system}.korri-signs-of-rain-plugin' \
          'Signs of Rain ARM plugin builds need an approved ARM builder; see plugins/signs-of-rain/README.md.' \
          'Register its exact packaged PCK in the existing library; no general PCK discovery is added.' \
          'ZQuest Classic moved to korri-os/plugins as @korri:zquest-classic.' \
          'Private quest editing proof, not a complete sanitizer or rights clearance:' \
          '  nix run .#zquest-midi-proof -- --help' \
          '  nix run .#zquest-midi-proof-test -- --help' \
          '  nix run .#zquest-midi-proof-runtime -- --help' \
          'Keep quest inputs and outputs outside Git and public caches. No device work.' \
          'Fallout CE engines support x86_64 and aarch64 Linux:' \
          '  nix build --no-link .#korri-plugin-fallout1-ce .#korri-plugin-fallout2-ce' \
          '  nix build --no-link .#checks.x86_64-linux.korri-fallout1-ce-plugin .#checks.x86_64-linux.korri-fallout2-ce-plugin' \
          '  nix build --no-link .#checks.aarch64-linux.korri-fallout1-ce-plugin .#checks.aarch64-linux.korri-fallout2-ce-plugin' \
          'Fallout runners need registered MASTER.DAT releases and writable installed data folders.' \
          'OpenGOAL supports x86_64-linux and aarch64-linux; builds and preparation run off-device:' \
          '  nix build --no-link .#korri-opengoal-program' \
          '  nix build --no-link .#checks.x86_64-linux.korri-opengoal-plugin' \
          '  nix build --no-link .#checks.aarch64-linux.korri-opengoal-plugin' \
          '  nix run .#prepare-opengoal -- --game jak2 --instruction-set arm64 --iso /path/to/owned.iso --output /path/to/new-data' \
          'OpenGOAL requires architecture-matched out/<game>/iso/GAME.CGO releases and their complete prepared directories.' \
          '2 Ship 2 Harkinian supports x86_64 and aarch64 Linux:' \
          '  nix build --no-link .#korri-2ship-program' \
          '  nix build --no-link .#checks.x86_64-linux.korri-2ship-plugin' \
          '  nix build --no-link .#checks.aarch64-linux.korri-2ship-plugin' \
          'SMW builds need no ROM. Its verify app explicitly uses an owned ROM.' \
          'No signing, binary publication or device installation runs here.'
      '';
    };
  in
  {
    packages = packages // {
      korri-hashlink-fill-program = hashlinkFillProgram;
      korri-plugin-super-mario-world = smwPlugin;
      korri-plugin-signs-of-rain = signsOfRainPlugin;
      korri-plugin-fallout1-ce = fallout1Plugin;
      korri-plugin-fallout2-ce = fallout2Plugin;
    }
    // pkgs.lib.mapAttrs' (
      name: program: pkgs.lib.nameValuePair "korri-${name}-program" program
    ) folderPrograms;
    checks = {
      korri-hashlink-fill-plugin = import ./hashlink-fill-check.nix {
        inherit pkgs;
        program = hashlinkFillProgram;
        contract = korri.lib.${system}.pluginContract;
        surface = korri + "/contracts/generated/surface.ts";
        settings = korri.lib.${system}.pluginSettingsContract;
        inherit (korri.packages.${system}.korrid) devDeclaration;
      };
      korri-2ship-plugin = folderCheck "2ship";
      korri-signs-of-rain-plugin = import ./signs-of-rain-check.nix {
        inherit pkgs signsOfRainPackage;
        package = signsOfRainPlugin;
        contract = korri.lib.${system}.pluginContract;
        hostPackage = korri.packages.${system}.korri-plugin-host;
        korridPackage = korri.packages.${system}.korrid;
      };
      korri-fallout1-ce-plugin = falloutCheck "fallout1-ce" "fallout-ce" fallout1Plugin;
      korri-fallout2-ce-plugin = falloutCheck "fallout2-ce" "fallout2-ce" fallout2Plugin;
      korri-super-mario-world-plugin = import ./smw-check.nix {
        inherit pkgs;
        package = smwPlugin;
        contract = korri.lib.${system}.pluginContract;
        hostPackage = korri.packages.${system}.korri-plugin-host;
        korridPackage = korri.packages.${system}.korrid;
      };
      korri-mega-man-rock-n-roll-source = import ./mega-man-rock-n-roll-source-check.nix {
        inherit pkgs;
      };
      korri-mega-man-arena-source = import ./mega-man-arena-source-check.nix { inherit pkgs; };
      korri-mega-man-rock-n-roll-plugin = folderCheck "mega-man-rock-n-roll";
      korri-mega-man-maker-source = import ./mega-man-maker-source-check.nix { inherit pkgs; };
      korri-mega-man-maker-plugin = folderCheck "mega-man-maker";
      korri-opengoal-plugin = folderCheck "opengoal";
    }
    // pkgs.lib.optionalAttrs (system == "aarch64-linux") {
      korri-mega-man-arena-plugin = import ./mega-man-arena-check.nix {
        inherit pkgs;
        package = megaManArenaPlugin;
        contract = korri.lib.${system}.pluginContract;
      };
    };
    formatter = pkgs.nixfmt;
    apps = {
      zquest-midi-proof = {
        type = "app";
        program = "${zquestMidiProof.proof}/bin/zquest-midi-proof";
        meta.description = "Privately prove unchanged QST save/reload and one MIDI-slot removal.";
      };
      zquest-midi-proof-test = {
        type = "app";
        program = "${zquestMidiProof.test}/bin/zquest-midi-proof-test";
        meta.description = "Run editing-proof and timeout-cleanup checks against a privately supplied quest.";
      };
      zquest-midi-proof-runtime = {
        type = "app";
        program = "${zquestMidiProof.runtime}/bin/zquest-midi-proof-runtime";
        meta.description = "Compare three private QSTs off-device with network isolation and null audio.";
      };
      verify-smw = {
        type = "app";
        program = "${verifySmw}/bin/verify-smw";
        meta.description = "Test SMW startup and snapshot reload with an owned ROM on a build machine.";
      };
      help = {
        type = "app";
        program = "${help}/bin/korri-plugins-help";
        meta.description = "List build and check commands.";
      };
    }
    // pkgs.lib.optionalAttrs (system == "x86_64-linux") {
      prepare-opengoal = {
        type = "app";
        program = "${prepareOpengoal}/bin/prepare-opengoal";
        meta.description = "Prepare owned PS2 game data on an x86_64 build machine, never on a target device.";
      };
    };
  }
)
