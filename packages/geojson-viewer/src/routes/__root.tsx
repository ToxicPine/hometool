import {
  createRootRoute,
  type ErrorComponentProps,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import type { ReactNode } from "react";
import leafletCss from "leaflet/dist/leaflet.css?url";
import appCss from "../styles.css?url";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      {
        name: "description",
        content:
          "An accessible full-screen map of a GeoJSON FeatureCollection in London",
      },
      { title: "London GeoJSON map" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      {
        rel: "preconnect",
        href: "https://fonts.gstatic.com",
        crossOrigin: "anonymous",
      },
      {
        rel: "stylesheet",
        href:
          "https://fonts.googleapis.com/css2?family=Lato:wght@400;700&display=swap",
      },
      { rel: "stylesheet", href: leafletCss },
      { rel: "stylesheet", href: appCss },
    ],
  }),
  shellComponent: RootDocument,
  errorComponent: MapUnavailable,
});

// The likeliest failure here is a GeoJSON file that could not be read, and the
// message says which file and why; a blank "Something went wrong!" does not.
function MapUnavailable({ error }: ErrorComponentProps) {
  return (
    <main className="app-error" role="alert">
      <h1>The map could not be loaded</h1>
      <pre>{error.message}</pre>
    </main>
  );
}

function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}
