{ pkgs, system, systems }:
let
  sources = {
    x86_64-linux = {
      name = "linux-x64-baseline";
      hash = "sha256-cd6LqKCy4MOl7bAHkSrSyabhA42JqwkFLUgQ55duwRE=";
    };
    aarch64-linux = {
      name = "linux-aarch64";
      hash = "sha256-imEB0JUISkRmpVlnTSdxSTTmUFHdKK3sMfyiRjRvgfs=";
    };
    aarch64-darwin = {
      name = "darwin-aarch64";
      hash = "sha256-yTDX6/AuvvW6KyzT2YsZOJHiT8yq+tK0MEB4AzWPT4o=";
    };
  };
in
# Match ToxicPine/expo-bun-template: a dated canary with check, lint and fmt.
pkgs.bun.overrideAttrs (final: previous: {
  version = "1.4.5-canary.20261125.1";
  src = pkgs.fetchurl {
    url = "https://registry.npmjs.org/@oven/bun-${sources.${system}.name}/-/bun-${sources.${system}.name}-${final.version}.tgz";
    hash = sources.${system}.hash;
  };
  sourceRoot = "package/bin";
  meta = previous.meta // { platforms = systems; };
})
