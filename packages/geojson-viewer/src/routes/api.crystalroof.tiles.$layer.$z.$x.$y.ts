import { createFileRoute } from "@tanstack/react-router";
import { createCrystalRoofTileResponse } from "../server/crystalroof.server.ts";

export const Route = createFileRoute(
  "/api/crystalroof/tiles/$layer/$z/$x/$y",
)({
  server: {
    handlers: {
      GET: ({ params }) =>
        createCrystalRoofTileResponse(
          params.layer,
          params.z,
          params.x,
          params.y,
        ),
    },
  },
});
