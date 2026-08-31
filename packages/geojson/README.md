# geojson

Read, validate, update, and write the GeoJSON format shared by hometool
commands.

## Usage

```ts
import {
  readFeatureCollection,
  resolveRegionInputs,
  writeFeatureCollection,
} from "@hometool/geojson";
```

The package also exports region-option helpers and `refreshKeyedPoints` for
updating an owned point layer. Hometool files use a `FeatureCollection` with
unique feature IDs and preserve input metadata in a top-level `sources` array.
