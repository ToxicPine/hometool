# cli

Shared command descriptors, argument parsing, help output, and CLI error
handling.

## Usage

```ts
import { runCli } from "@hometool/cli/main";
import { commands } from "./registry.ts";

await runCli("my-tool", commands);
```
