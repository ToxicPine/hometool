import { createFileRoute } from "@tanstack/react-router";
import {
  createPointViewportResponse,
  withFeatureStore,
} from "../server/point-api.server.ts";

export const Route = createFileRoute("/api/points")({
  server: {
    handlers: {
      GET: ({ request }) =>
        withFeatureStore((store) =>
          createPointViewportResponse(store, request.url),
        ),
    },
  },
});
