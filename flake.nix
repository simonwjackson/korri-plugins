{
  description = "Personal Korri plugins, built separately from Korri OS";

  inputs = {
    korri.url = "github:korri-os/korri/8d1590e7fd06bdffd0f31274135d7e17a1589c04";
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    flake-utils.url = "github:numtide/flake-utils";
    signs-of-rain.url = "github:simonwjackson/signs-of-rain/a5a320681fa0688a618b0894d04de1a00b1ad537";
  };

  outputs =
    {
      korri,
      nixpkgs,
      flake-utils,
      signs-of-rain,
      ...
    }:
    import ./nix {
      inherit
        korri
        nixpkgs
        flake-utils
        signs-of-rain
        ;
    };
}
