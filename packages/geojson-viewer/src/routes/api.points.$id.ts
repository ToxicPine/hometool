import { createFileRoute } from "@tanstack/react-router";
import {
  createPointDetailResponse,
  withFeatureStore,
} from "../server/point-api.server.ts";

export const Route = createFileRoute("/api/points/$id")({
  server: {
    handlers: {
      GET: ({ params }) =>
        withFeatureStore((store) =>
          createPointDetailResponse(store, params.id),
        ),
    },
  },
});
