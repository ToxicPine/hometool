{ pkgs }:
let
  inherit (pkgs) lib bun bun2nix;
  manifest = lib.importJSON ../package.json;
  src = lib.cleanSourceWith {
    src = ../.;
    filter = path: type:
      lib.cleanSourceFilter path type
      && !(builtins.elem (baseNameOf path) [ "node_modules" ".agents" ".output" ".tanstack" ".nixie" "result" ])
      && !(lib.hasPrefix ".env" (baseNameOf path));
  };
  bunDeps = bun2nix.fetchBunDeps {
    bunNix = ../bun.nix;
    overrides = bun2nix.patchedDependenciesToOverrides {
      patchedDependencies = lib.mapAttrs (_: path: ../. + "/${path}") manifest.patchedDependencies;
    };
  };
  common = {
    inherit src bunDeps;
    LD_LIBRARY_PATH = lib.optionalString pkgs.stdenv.hostPlatform.isLinux
      (lib.makeLibraryPath [ pkgs.stdenv.cc.cc.lib ]);
    dontRunLifecycleScripts = true;
    bunInstallFlags = [ "--frozen-lockfile" "--linker=isolated" ]
      ++ lib.optionals pkgs.stdenv.hostPlatform.isDarwin [ "--backend=copyfile" ];
    meta.license = lib.licenses.mit;
  };
  cliNames = [
    "crystalroof-api" "crystalroof-client" "geojson-ops" "geojson-sources"
    "rightmove" "spareroom" "traveltime"
  ];
  cli = lib.genAttrs cliNames (name: bun2nix.mkDerivation (common // {
    pname = name;
    packageJson = ../packages + "/${name}/package.json";
    bunRoot = "packages/${name}";
    bunCompileToBytecode = false;
    removeBunBuildFlags = [ "--sourcemap" ];
    bunInstallFlags = common.bunInstallFlags ++ [ "--production" "--filter=@hometool/${name}" ];
    doCheck = true;
    checkPhase = "./packages/${name}/${name} --help > /dev/null";
  }));
  # DuckDB loads platform-specific native addons at runtime, so this CLI is
  # bundled as JavaScript with its production native dependencies alongside it.
  foursquare = bun2nix.mkDerivation (common // {
    pname = "foursquare";
    dontStrip = true;
    packageJson = ../packages/foursquare/package.json;
    nativeBuildInputs = [ pkgs.makeWrapper ];
    bunInstallFlags = common.bunInstallFlags ++ [ "--production" "--filter=@hometool/foursquare" ];
    buildPhase = ''
      bun build --target=bun packages/foursquare/main.ts --external @duckdb/node-api --outfile=foursquare.mjs
    '';
    installPhase = ''
      mkdir -p "$out/lib/foursquare/packages/foursquare" "$out/bin"
      cp -R node_modules "$out/lib/foursquare/"
      cp -R packages/foursquare/node_modules "$out/lib/foursquare/packages/foursquare/"
      # Internal workspace imports are already in the bundle.
      rm -r "$out/lib/foursquare/packages/foursquare/node_modules/@hometool"
      cp foursquare.mjs "$out/lib/foursquare/packages/foursquare/"
      makeWrapper ${bun}/bin/bun "$out/bin/foursquare" \
        --add-flags "$out/lib/foursquare/packages/foursquare/foursquare.mjs" \
        ${lib.optionalString pkgs.stdenv.hostPlatform.isLinux ''--prefix LD_LIBRARY_PATH : "${lib.makeLibraryPath [ pkgs.stdenv.cc.cc.lib ]}"''}
    '';
    doInstallCheck = true;
    installCheckPhase = ''
      $out/bin/foursquare --help > /dev/null
      cd "$out/lib/foursquare/packages/foursquare"
      bun -e 'const {DuckDBInstance}=await import("@duckdb/node-api"); const db=await DuckDBInstance.create(":memory:"); const conn=await db.connect(); await conn.run("SELECT 42"); conn.closeSync(); db.closeSync();'
    '';
  });
  viewer = bun2nix.mkDerivation (common // {
    pname = "geojson-viewer";
    packageJson = ../packages/geojson-viewer/package.json;
    nativeBuildInputs = [ pkgs.makeWrapper ];
    buildPhase = ''
      bun run --cwd packages/geojson-viewer build
      bun build --target=bun packages/geojson-viewer/scripts/run.ts --outfile=viewer-run.js
    '';
    installPhase = ''
      mkdir -p "$out/lib/geojson-viewer/scripts" "$out/bin"
      cp -R packages/geojson-viewer/.output "$out/lib/geojson-viewer/"
      cp viewer-run.js "$out/lib/geojson-viewer/scripts/run.js"
      makeWrapper ${bun}/bin/bun "$out/bin/geojson-viewer" \
        --add-flags "$out/lib/geojson-viewer/scripts/run.js start"
    '';
  });
  tools = cli // { inherit foursquare; geojson-viewer = viewer; };
in
tools // {
  default = pkgs.symlinkJoin {
    name = "hometool";
    paths = builtins.attrValues tools;
  };
  workspace-checks = bun2nix.mkDerivation (common // {
    pname = "hometool-checks";
    version = "0.1.0";
    dontUseBunBuild = true;
    doCheck = true;
    checkPhase = ''
      bun run typecheck
      bun run lint
      bun run format
      bun run test
    '';
    installPhase = ''touch "$out"'';
  });
}
