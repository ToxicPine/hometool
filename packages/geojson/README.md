# geojson

The file format every command in this workspace reads and writes: a
FeatureCollection whose features carry unique ids, with the inputs' foreign
members preserved in a top-level `sources` array.

Everything is exported from `@hometool/geojson`:

- `lib/format.ts` — reading, writing and the types of the format itself:
  `readFeatureCollection`, `requireUniqueFeatureIds`, `collectSourceMetadata`,
  `writeFeatureCollection`, and `parseUnkeyedFeatureCollection` for documents
  whose features do not carry ids yet.
- `lib/regions.ts` — `--region <path[#id]>`, from the option a command declares
  (`regionOption`, `regionOptionDescriptor`, `regionHelp`) to the regions it
  resolves to (`resolveRegionInputs`).
- `lib/refresh.ts` — `refreshKeyedPoints`, the layer of points a command owns
  inside files it does not.

## Environment

No environment variables are required.

## Usage

```ts
import {
  readFeatureCollection,
  resolveRegionInputs,
  writeFeatureCollection,
} from "@hometool/geojson";
```
