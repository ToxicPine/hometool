import {
  expectSuccess,
  parseJsonResponse,
  request,
  type RightmoveClient,
} from "./http.ts";
import {
  type DrawnArea,
  drawnAreasResponseSchema,
  saveDrawnAreaResponseSchema,
} from "./schemas.ts";

export type { DrawnArea };

// One polygon per "drawn area", renameable only in place, sso2 required on
// every call. Assembled into named regions by ./saved_perimeter.ts.

export async function listDrawnAreas(
  client: RightmoveClient,
): Promise<DrawnArea[]> {
  const url = new URL("/api/property-search/map/drawnAreas", client.baseUrl);
  const response = await request(client, url, "application/json");
  await expectSuccess(response, "listing saved areas");
  const parsed = await parseJsonResponse(
    response,
    drawnAreasResponseSchema,
    "saved areas",
  );
  return parsed.response.drawnAreas;
}

export async function createDrawnArea(
  client: RightmoveClient,
  name: string,
  polylines: readonly string[],
): Promise<number> {
  const url = new URL("/api/property-search/map/saveDrawnArea", client.baseUrl);
  const response = await request(client, url, "application/json", {
    method: "POST",
    body: JSON.stringify({ polygons: polylines, name }),
  });
  await expectSuccess(response, "saving the area");
  const parsed = await parseJsonResponse(
    response,
    saveDrawnAreaResponseSchema,
    "saved area",
  );
  return parsed.drawnAreaId;
}

export async function renameDrawnArea(
  client: RightmoveClient,
  id: number,
  name: string,
): Promise<void> {
  const url = new URL(
    `/api/property-search/map/updateDrawnArea/${id}`,
    client.baseUrl,
  );
  const response = await request(client, url, "application/json", {
    method: "POST",
    body: JSON.stringify({ name }),
  });
  await expectSuccess(response, "renaming the area");
  await response.body?.cancel();
}

export async function deleteDrawnArea(
  client: RightmoveClient,
  id: number,
): Promise<void> {
  const url = new URL(
    `/api/property-search/map/deleteDrawnArea/${id}`,
    client.baseUrl,
  );
  const response = await request(client, url, "application/json", {
    method: "POST",
  });
  await expectSuccess(response, "deleting the area");
  await response.body?.cancel();
}
