import {
  expectAuthorized,
  expectOk,
  parseJsonResponse,
  request,
  requireAuthenticated,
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

async function checkDrawnAreaResponse(
  response: Response,
  action: string,
): Promise<void> {
  await expectAuthorized(response);
  await expectOk(response, action);
}

export async function listDrawnAreas(
  client: RightmoveClient,
): Promise<DrawnArea[]> {
  requireAuthenticated(client);
  const url = new URL("/api/property-search/map/drawnAreas", client.baseUrl);
  const response = await request(client, url, "application/json");
  await checkDrawnAreaResponse(response, "listing saved areas");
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
  requireAuthenticated(client);
  const url = new URL("/api/property-search/map/saveDrawnArea", client.baseUrl);
  const response = await request(client, url, "application/json", {
    method: "POST",
    body: JSON.stringify({ polygons: polylines, name }),
  });
  await checkDrawnAreaResponse(response, "saving the area");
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
  requireAuthenticated(client);
  const url = new URL(
    `/api/property-search/map/updateDrawnArea/${id}`,
    client.baseUrl,
  );
  const response = await request(client, url, "application/json", {
    method: "POST",
    body: JSON.stringify({ name }),
  });
  await checkDrawnAreaResponse(response, "renaming the area");
  await response.body?.cancel();
}

export async function deleteDrawnArea(
  client: RightmoveClient,
  id: number,
): Promise<void> {
  requireAuthenticated(client);
  const url = new URL(
    `/api/property-search/map/deleteDrawnArea/${id}`,
    client.baseUrl,
  );
  const response = await request(client, url, "application/json", {
    method: "POST",
  });
  await checkDrawnAreaResponse(response, "deleting the area");
  await response.body?.cancel();
}
