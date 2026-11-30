{ pkgs, bunTools }:
let
  inherit (pkgs) lib;
  commands = [
    "crystalroof-api" "crystalroof-client" "foursquare" "geojson-ops"
    "geojson-sources" "rightmove" "spareroom" "traveltime"
  ];
in
pkgs.stdenvNoCC.mkDerivation {
  pname = "hometool";
  version = "0.1.0";
  src = lib.cleanSourceWith {
    src = ./.;
    filter = path: type:
      lib.cleanSourceFilter path type
      && !(builtins.elem (baseNameOf path) [ "node_modules" ".agents" ".output" ".tanstack" ".nixie" "result" ])
      && !(lib.hasPrefix ".env" (baseNameOf path));
  };
  nativeBuildInputs = [ pkgs.bun bunTools.hook pkgs.makeWrapper ];
  bunDeps = bunTools.fetchBunDeps { bunNix = ./bun.nix; };
  bunInstallFlags = [ "--frozen-lockfile" "--linker=isolated" ]
    ++ lib.optionals pkgs.stdenv.hostPlatform.isDarwin [ "--backend=copyfile" ];
  # Native dependencies ship their platform binaries as optional packages.
  # The root postinstall regenerates bun.nix, which is already checked in.
  dontRunLifecycleScripts = true;
  LD_LIBRARY_PATH = lib.optionalString pkgs.stdenv.hostPlatform.isLinux
    (lib.makeLibraryPath [ pkgs.stdenv.cc.cc.lib ]);
  buildPhase = ''
    runHook preBuild
    bun run --cwd packages/geojson-viewer build
    runHook postBuild
  '';
  doCheck = true;
  checkPhase = ''
    runHook preCheck
    bun run typecheck
    bun run test
    runHook postCheck
  '';
  installPhase = ''
    runHook preInstall
    mkdir -p "$out/share/hometool" "$out/bin"
    cp -R packages clients node_modules package.json bun.lock "$out/share/hometool/"
    ${lib.concatMapStringsSep "\n" (command: ''
      makeWrapper ${pkgs.bun}/bin/bun "$out/bin/${command}" \
        --add-flags "run $out/share/hometool/packages/${command}/main.ts" \
        ${lib.optionalString pkgs.stdenv.hostPlatform.isLinux ''--prefix LD_LIBRARY_PATH : "${lib.makeLibraryPath [ pkgs.stdenv.cc.cc.lib ]}"''}
    '') commands}
    makeWrapper ${pkgs.bun}/bin/bun "$out/bin/geojson-viewer" \
      --add-flags "run $out/share/hometool/packages/geojson-viewer/scripts/run.ts start"
    runHook postInstall
  '';
  meta = {
    description = "Command-line tools and a map viewer for housing searches";
    platforms = [ "x86_64-linux" "aarch64-linux" "aarch64-darwin" ];
    license = lib.licenses.mit;
  };
}
