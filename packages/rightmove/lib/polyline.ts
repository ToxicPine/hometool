// Google encoded-polyline algorithm (precision 5), the format Rightmove uses
// for draw-a-search perimeters and region geometry.

export type LatLng = readonly [latitude: number, longitude: number];

export function encodePolyline(points: readonly LatLng[]): string {
  let output = "";
  let previousLatitude = 0;
  let previousLongitude = 0;
  for (const [latitude, longitude] of points) {
    const scaledLatitude = Math.round(latitude * 1e5);
    const scaledLongitude = Math.round(longitude * 1e5);
    for (
      let delta of [
        scaledLatitude - previousLatitude,
        scaledLongitude - previousLongitude,
      ]
    ) {
      delta = delta < 0 ? ~(delta << 1) : delta << 1;
      while (delta >= 0x20) {
        output += String.fromCharCode((0x20 | (delta & 0x1f)) + 63);
        delta >>= 5;
      }
      output += String.fromCharCode(delta + 63);
    }
    previousLatitude = scaledLatitude;
    previousLongitude = scaledLongitude;
  }
  return output;
}

export function decodePolyline(encoded: string): LatLng[] {
  const points: LatLng[] = [];
  let index = 0;
  let latitude = 0;
  let longitude = 0;
  while (index < encoded.length) {
    for (const axis of [0, 1]) {
      let result = 0;
      let shift = 0;
      let byte: number;
      do {
        if (index >= encoded.length) {
          throw new Error("truncated polyline");
        }
        byte = encoded.charCodeAt(index++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20);
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      if (axis === 0) {
        latitude += delta;
      } else {
        longitude += delta;
      }
    }
    points.push([latitude / 1e5, longitude / 1e5]);
  }
  return points;
}
