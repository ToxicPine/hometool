import { createFileRoute } from "@tanstack/react-router";
import { MapPage } from "../components/MapPage.tsx";
import { getMapBootstrap } from "../map-data.ts";

export const Route = createFileRoute("/")({
  loader: () => getMapBootstrap(),
  component: MapRoute,
});

function MapRoute() {
  return <MapPage bootstrap={Route.useLoaderData()} />;
}
