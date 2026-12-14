# Core ADR 0107: a per-game plugin folder's one program. program.nix names
# the files the plugin runs (`files.<key>`); the program holds each as
# bin/<key>, and plugin.ts names them as <plugin>/<key>.
{ pkgs }:
name: built:
pkgs.runCommand "korri-${name}-program" { } ''
  mkdir -p "$out/bin"
  ${pkgs.lib.concatStrings (
    pkgs.lib.mapAttrsToList (key: file: ''
      ln -s ${file} "$out/bin/${key}"
    '') built.files
  )}
''
