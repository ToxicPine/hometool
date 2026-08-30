import {
  expectAuthorized,
  expectOk,
  parseJsonResponse,
  request,
  requireAuthenticated,
  type RightmoveClient,
} from "./http.ts";
import { propertyNoteResponseSchema } from "./schemas.ts";

// A listing carries at most one private note, and there is no delete endpoint:
// saving an empty note is how the site removes one. Sending null, or omitting
// the field, is rejected with 400.
export async function setPropertyNote(
  client: RightmoveClient,
  propertyId: number,
  note: string,
): Promise<string> {
  requireAuthenticated(client);
  const url = new URL("/properties/api/user/note", client.baseUrl);
  const response = await request(client, url, "application/json", {
    method: "POST",
    body: JSON.stringify({ propertyId: String(propertyId), note }),
  });
  await expectAuthorized(response);
  await expectOk(
    response,
    note === "" ? "removing the note" : "saving the note",
  );
  const parsed = await parseJsonResponse(
    response,
    propertyNoteResponseSchema,
    "note",
  );
  return parsed.propertyNote;
}
