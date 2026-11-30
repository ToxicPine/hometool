{
  description = "Development environment for hometool";

  nixConfig = {
    extra-substituters = [ "https://cache.numtide.com" ];
    extra-trusted-public-keys = [
      "niks3.numtide.com-1:DTx8wZduET09hRmMtKdQDxNNthLQETkc/yaX7M4qK0g="
    ];
  };

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
  inputs.bun2nix.url = "github:nix-community/bun2nix";
  inputs.bun2nix.inputs.nixpkgs.follows = "nixpkgs";
  inputs.llm-agents.url = "github:numtide/llm-agents.nix";
  inputs.jail-nix.url = "sourcehut:~alexdavid/jail.nix";
  inputs.agenix.url = "github:ryantm/agenix";
  inputs.agenix.inputs.nixpkgs.follows = "nixpkgs";
  inputs.agenix.inputs.darwin.follows = "";
  inputs.agenix.inputs.home-manager.follows = "";

  outputs =
    {
      self,
      nixpkgs,
      bun2nix,
      llm-agents,
      jail-nix,
      agenix,
      ...
    }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
      ];
      forAllSystems = nixpkgs.lib.genAttrs systems;
      pkgsFor = system: import nixpkgs {
        inherit system;
        overlays = [
          (_final: previous: {
            bun = import ./nix-support/bun.nix { pkgs = previous; inherit system systems; };
          })
          bun2nix.overlays.default
        ];
      };
    in
    {
      packages = forAllSystems (system: import ./nix-support/packages.nix { pkgs = pkgsFor system; });
      checks = forAllSystems (system: {
        workspace = self.packages.${system}.workspace-checks;
        packages = self.packages.${system}.default;
      });
      devShells = forAllSystems (
        system:
        let
          pkgs = pkgsFor system;
          secretsHook = ''
            (
              umask 077
              while [ ! -f secrets.nix ] && [ "$PWD" != / ]; do cd ..; done
              [ -f secrets.nix ] || exit 0
              while IFS= read -r -d $'\0' encrypted; do
                target="''${encrypted%/*}/.''${encrypted##*/enc.}"
                plaintext="$(${agenix.packages.${system}.default}/bin/agenix -d "''${encrypted#./}")" || continue
                while IFS= read -r line; do
                  [[ "$line" =~ ^[[:space:]]*(export[[:space:]]+)?([A-Za-z_][A-Za-z0-9_]*)[[:space:]]*= ]] || continue
                  key="''${BASH_REMATCH[2]}"
                  if existing="$(${pkgs.gnugrep}/bin/grep -E "^[[:space:]]*(export[[:space:]]+)?$key[[:space:]]*=" "$target" 2>/dev/null)"; then
                    existing="''${existing##*$'\n'}"
                    [ "''${existing#*=}" = "''${line#*=}" ] || printf 'hometool: %s: keeping existing %s (encrypted assignment differs)\n' "$target" "$key" >&2
                  else
                    printf '\n%s\n' "$line" >> "$target"
                  fi
                done <<< "$plaintext"
                [ ! -f "$target" ] || chmod 600 "$target"
              done < <(${pkgs.findutils}/bin/find . -type d \( -name .git -o -name node_modules -o -name .direnv \) -prune -o -type f \( -name enc.env -o -name 'enc.env.*' \) -print0)
            )
          '';
          # DuckDB's npm native module loads the C++ runtime by soname.
          nativeLibraries = pkgs.lib.optionals pkgs.stdenv.hostPlatform.isLinux [
            pkgs.stdenv.cc.cc.lib
          ];
          nativeLibraryHook = pkgs.lib.optionalString pkgs.stdenv.hostPlatform.isLinux ''
            export LD_LIBRARY_PATH="${pkgs.lib.makeLibraryPath nativeLibraries}''${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
          '';
          devPackages = [
            pkgs.bun
            pkgs.bun2nix
            llm-agents.packages.${system}.agent-browser
            agenix.packages.${system}.default
          ] ++ nativeLibraries;
          jail = jail-nix.lib.init pkgs;
          jailedBash = jail "hometool-shell" "${pkgs.bashInteractive}/bin/bash" (c: with c; [
            network
            no-new-session
            (add-pkg-deps (devPackages ++ [ pkgs.opencode pkgs.bashInteractive pkgs.git pkgs.ripgrep ]))
            (add-runtime ''
              mkdir -p "$HOME/.config/opencode" "$HOME/.local/share/opencode"
              workspace="$(${pkgs.git}/bin/git rev-parse --show-toplevel 2>/dev/null || pwd)"
              gitDir="$(${pkgs.git}/bin/git rev-parse --path-format=absolute --git-common-dir 2>/dev/null || true)"
            '')
            (readwrite (noescape ''"$workspace"''))
            (try-readwrite (noescape ''"$gitDir"''))
            (readwrite (noescape ''"$HOME/.config/opencode"''))
            (readwrite (noescape ''"$HOME/.local/share/opencode"''))
            (set-env "AGENT_BROWSER_ARGS" "--no-sandbox")
          ]);
        in
        {
          default = pkgs.mkShell {
            packages = devPackages;
            shellHook = secretsHook + nativeLibraryHook;
          };
        }
        // nixpkgs.lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
          opencode = pkgs.mkShell {
            packages = devPackages ++ [ pkgs.opencode ];
            shellHook = ''
              ${secretsHook}
              ${nativeLibraryHook}
              exec ${jailedBash}/bin/hometool-shell
            '';
          };
        }
      );
    };
}
