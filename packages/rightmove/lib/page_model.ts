import { unflatten } from "devalue";
import { z } from "zod";

// The page embeds `{data: "<json>", encoding?: "on"}`; anything else is a
// page layout this scraper does not understand and must say so, rather than
// feeding undefined into JSON.parse.
const envelopeSchema = z.object({
  data: z.string(),
  encoding: z.string().optional(),
});

function decodeModelEnvelope(literal: unknown): unknown {
  const envelope = envelopeSchema.safeParse(literal);
  if (!envelope.success) {
    throw new Error("__PAGE_MODEL is not the expected {data, encoding} shape");
  }
  const { data, encoding } = envelope.data;
  // encoding "on" marks the devalue flatten format; otherwise plain JSON
  return encoding === "on" ? unflatten(JSON.parse(data)) : JSON.parse(data);
}

// `window.__PAGE_MODEL = {...}` shares its script tag with other statements, so
// the literal is carved out with a string-aware brace scan rather than a regex.
export function extractPageModel(html: string): unknown {
  const anchor = html.indexOf("window.__PAGE_MODEL");
  if (anchor === -1) {
    throw new Error("page does not embed a __PAGE_MODEL");
  }
  const start = html.indexOf("{", anchor);
  if (start === -1) {
    throw new Error("malformed __PAGE_MODEL assignment");
  }
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < html.length; i++) {
    const character = html[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === "\\") {
      escaped = true;
      continue;
    }
    if (inString) {
      if (character === '"') {
        inString = false;
      }
      continue;
    }
    if (character === '"') {
      inString = true;
    } else if (character === "{") {
      depth++;
    } else if (character === "}" && --depth === 0) {
      return decodeModelEnvelope(JSON.parse(html.slice(start, i + 1)));
    }
  }
  throw new Error("unterminated __PAGE_MODEL literal");
}
