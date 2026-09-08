let
  publicKeys = builtins.filter (line: line != "" && builtins.substring 0 1 line != "#") (
    builtins.filter builtins.isString (builtins.split "\n" (builtins.readFile ./secrets.pub))
  );
  isSecret = name: builtins.match "enc\\.env(\\..+)?" name != null;
  scan = directory: prefix:
    builtins.concatLists (builtins.attrValues (builtins.mapAttrs (name: type:
      if type == "directory" && !(builtins.elem name [ ".git" "node_modules" ".direnv" ]) then
        scan (directory + "/${name}") "${prefix}${name}/"
      else if type == "regular" && isSecret name then
        [{ name = "${prefix}${name}"; value = { inherit publicKeys; }; }]
      else []
    ) (builtins.readDir directory)));
  # agenix exports FILE when editing, including files that do not exist yet.
  requested = builtins.getEnv "FILE";
in
builtins.listToAttrs (scan ./. "")
// (if isSecret (builtins.baseNameOf requested) then {
  ${requested} = { inherit publicKeys; };
} else {})
