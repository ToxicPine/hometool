import { unflatten } from "devalue";

interface EncodedPageModel {
  data: string;
  encoding?: string;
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
      const model = JSON.parse(html.slice(start, i + 1)) as EncodedPageModel;
      // encoding "on" marks the devalue flatten format; otherwise plain JSON
      return model.encoding === "on"
        ? unflatten(JSON.parse(model.data))
        : JSON.parse(model.data);
    }
  }
  throw new Error("unterminated __PAGE_MODEL literal");
}
