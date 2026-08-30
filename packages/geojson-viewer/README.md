# geojson-viewer

## Environment

No environment variables are required.

## Usage

```sh
cd packages/geojson-viewer
npm install
npm run dev -- /path/to/features.geojson
```

For production:

```sh
npm run build
npm start -- /path/to/features.geojson
```

The input must be a GeoJSON `FeatureCollection` whose features have unique,
non-empty string or finite numeric IDs.
