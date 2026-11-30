import { test } from "bun:test";
import { readFile } from "node:fs/promises";
import { assert, assertEquals } from "../../../tests/assert.ts";
import type { RawArgs } from "@hometool/cli/command";
import { commands } from "../registry.ts";
import { censusDatasets } from "../commands/census.ts";
import { raw, runCommand } from "./helpers.ts";

/**
 * Proof of full endpoint coverage: for every operation in the OpenAPI
 * document there is a CLI invocation whose request hits exactly that path
 * template, and every query parameter that operation documents is reachable
 * through an option. The census dataset table is additionally cross-checked
 * against the document's area_type enums, so the CLI's "impossible
 * combination" validation can never drift from the schema.
 */

const specUrl = new URL("../../../schemas/crystalroof.json", import.meta.url);
const spec = JSON.parse(await readFile(specUrl, "utf8")) as {
  paths: Record<
    string,
    {
      get?: {
        operationId: string;
        parameters?: {
          name: string;
          in: string;
          schema?: { enum?: string[] };
        }[];
      };
    }
  >;
};

const templates = Object.keys(spec.paths);

function templateFor(pathname: string): string | undefined {
  const path = pathname.replace(/^\/customer-api/, "");
  return templates.find((template) => {
    const pattern = new RegExp(
      "^" +
        template
          .split(/(\{[^}]+\})/)
          .map((part) =>
            part.startsWith("{")
              ? "[^/]+"
              : part.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&"),
          )
          .join("") +
        "$",
    );
    return pattern.test(path);
  });
}

function queryParametersOf(template: string): string[] {
  const operation = spec.paths[template].get;
  assert(operation !== undefined, `${template} has no GET operation`);
  return (operation.parameters ?? [])
    .filter((parameter) => parameter.in === "query")
    .map((parameter) => parameter.name);
}

/**
 * One invocation per command, every option it exposes given a valid value, so
 * a request carries every query parameter the command can send.
 */
const nonCensusInvocations: [keyof typeof commands, RawArgs][] = [
  ["deprivation", raw(["W60WW"])],
  ["income", raw(["W60WW"])],
  ["broadband", raw(["W60WW"])],
  ["area-classification", raw(["W60WW"])],
  ["postcode-details", raw(["W60WW"])],
  ["council-tax", raw(["Flat 1, Invermead Close, London, W6 0WW"])],
  ["flood-risk", raw(["W60WW"], { "api-version": ["1"] })],
  ["flood-risk", raw(["W60WW"])],
  ["crime-rate", raw(["W60WW"], { "area-type": ["lsoa"] })],
  ["crime-history", raw(["W60WW"], { "area-type": ["region"] })],
  ["crime-monthly", raw(["W60WW"], { month: ["latest"] })],
  [
    "crime-nearby",
    raw(["W60WW"], {
      radius: ["1609"],
      month: ["latest"],
      "counts-only": [true],
    }),
  ],
  [
    "restaurants",
    raw(["W60WW"], {
      "business-type": ["restaurantCafeCanteen"],
      rating: ["veryGood"],
      limit: ["5"],
    }),
  ],
  [
    "groceries",
    raw(["W60WW"], {
      "business-type": ["retailersSupermarketsHypermarkets"],
      rating: ["veryGood"],
      limit: ["5"],
    }),
  ],
  [
    "schools",
    raw(["W60WW"], {
      phase: ["primary"],
      ofsted: ["outstanding"],
      funding: ["stateFunded"],
      gender: ["boys"],
      limit: ["5"],
    }),
  ],
  [
    "green-spaces",
    raw(["W60WW"], {
      type: ["allotmentsOrCommunityGrowingSpaces"],
      limit: ["3"],
    }),
  ],
  ["bus-stops", raw(["W60WW"], { limit: ["5"] })],
  ["rail-stations", raw(["W60WW"], { limit: ["5"] })],
  ["london-stations", raw(["W60WW"], { mode: ["tube"], limit: ["5"] })],
  ["roads", raw(["W60WW"])],
  ["noise-sources", raw(["W60WW"])],
  [
    "planning",
    raw(["W60WW"], {
      status: ["approved"],
      type: ["full"],
      "updated-within-days": ["3650"],
      documents: [true],
      limit: ["5"],
    }),
  ],
  ["planning-details", raw(["412d4ea97ea12574b24706899f257ebc"])],
  [
    "planning-tile",
    raw(["17", "65444", "43587"], {
      epsg: ["3857"],
      "tile-size": ["256"],
      format: ["json"],
      "updated-within-days": ["3650"],
      status: ["approved"],
      type: ["full"],
      limit: ["50"],
    }),
  ],
  ["overlay-crime", raw(["W60WW"], { variant: ["total"], radius: ["1000"] })],
  ["overlay-flood", raw(["W60WW"], { variant: ["rivers"], radius: ["1000"] })],
  [
    "overlay-noise",
    raw(["W60WW"], { variant: ["combined"], radius: ["1000"] }),
  ],
];

/**
 * Query parameters a command deliberately does not offer, keyed by command.
 * Nothing is omitted today; an entry here is a decision to be argued for, not
 * a gap to be discovered.
 */
const intentionallyOmitted: Partial<
  Record<keyof typeof commands, readonly string[]>
> = {};

test("every OpenAPI operation is reachable through the CLI", async () => {
  const covered = new Map<string, string>();

  async function record(
    commandName: keyof typeof commands,
    rawArgs: RawArgs,
    label: string,
  ) {
    const { requests } = await runCommand(commands[commandName], rawArgs);
    assertEquals(
      requests.length,
      1,
      `${label} made ${requests.length} requests`,
    );
    const template = templateFor(requests[0].url.pathname);
    assert(
      template !== undefined,
      `${label} requested ${
        requests[0].url.pathname
      }, which matches no path in the OpenAPI document`,
    );
    covered.set(template, label);
  }

  for (const [commandName, rawArgs] of nonCensusInvocations) {
    await record(
      commandName,
      rawArgs,
      `${commandName} ${JSON.stringify(rawArgs)}`,
    );
  }
  for (const dataset of Object.keys(censusDatasets)) {
    await record("census", raw([dataset, "W60WW"]), `census ${dataset}`);
  }

  const missing = templates.filter((template) => !covered.has(template));
  assertEquals(
    missing,
    [],
    `OpenAPI paths not reachable through any CLI command: ${missing.join(
      ", ",
    )}`,
  );
  assertEquals(covered.size, templates.length);
});

test("every documented query parameter has an option behind it", async () => {
  for (const [commandName, rawArgs] of nonCensusInvocations) {
    const { requests } = await runCommand(commands[commandName], rawArgs);
    const url = requests[0].url;
    const template = templateFor(url.pathname);
    assert(template !== undefined, `${commandName} hit an unknown path`);
    const omitted = intentionallyOmitted[commandName] ?? [];
    const sent = new Set(url.searchParams.keys());
    const unreachable = queryParametersOf(template).filter(
      (parameter) => !sent.has(parameter) && !omitted.includes(parameter),
    );
    assertEquals(
      unreachable,
      [],
      `${commandName} exposes no option for ${unreachable.join(", ")}`,
    );
  }
  for (const [name, dataset] of Object.entries(censusDatasets)) {
    const { requests } = await runCommand(
      commands["census"],
      raw([name, "W60WW"], { "area-type": [dataset.areaTypes[0]] }),
    );
    const url = requests[0].url;
    assertEquals(url.searchParams.get("area_type"), dataset.areaTypes[0]);
    // The same theorem the non-census commands get: a regenerated spec that
    // grows a census query parameter must fail here, not pass silently.
    const template = templateFor(url.pathname);
    assert(template !== undefined, `census ${name} hit an unknown path`);
    const sent = new Set(url.searchParams.keys());
    const unreachable = queryParametersOf(template).filter(
      (parameter) => !sent.has(parameter),
    );
    assertEquals(
      unreachable,
      [],
      `census ${name} exposes no option for ${unreachable.join(", ")}`,
    );
  }
});

test("census dataset table matches the OpenAPI area_type enums", async () => {
  for (const [name, dataset] of Object.entries(censusDatasets)) {
    const { requests } = await runCommand(
      commands["census"],
      raw([name, "W60WW"]),
    );
    const template = templateFor(requests[0].url.pathname);
    assert(template !== undefined, `census ${name} hit an unknown path`);
    const operation = spec.paths[template].get;
    assert(operation !== undefined);
    const areaType = operation.parameters?.find(
      (parameter) => parameter.name === "area_type" && parameter.in === "query",
    );
    assert(areaType !== undefined, `census ${name} has no area_type parameter`);
    assertEquals(
      [...dataset.areaTypes],
      areaType.schema?.enum,
      `census ${name} declares area types that differ from the OpenAPI document`,
    );
  }
});

test("census area-type reaches the request for every allowed value", async () => {
  // Spot-check one dataset per breadth tier with every allowed area type.
  for (const name of [
    "tenure",
    "industry",
    "main-language-detailed",
  ] as const) {
    for (const areaType of censusDatasets[name].areaTypes) {
      const { requests } = await runCommand(
        commands["census"],
        raw([name, "W60WW"], { "area-type": [areaType] }),
      );
      assertEquals(requests[0].url.searchParams.get("area_type"), areaType);
    }
  }
});
