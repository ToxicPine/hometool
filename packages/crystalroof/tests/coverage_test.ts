import { assert, assertEquals } from "./asserts.ts";
import type { RawArgs } from "@hometool/cli/command";
import { commands } from "../registry.ts";
import { censusDatasets } from "../commands/census.ts";
import { raw, runCommand } from "./helpers.ts";

/**
 * Proof of full endpoint coverage: for every operation in the OpenAPI
 * document there is a CLI invocation whose request hits exactly that path
 * template. The census dataset table is additionally cross-checked against
 * the document's area_type enums, so the CLI's "impossible combination"
 * validation can never drift from the schema.
 */

const specUrl = new URL("../../../schemas/crystalroof.json", import.meta.url);
const spec = JSON.parse(await Deno.readTextFile(specUrl)) as {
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
              : part.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&")
          )
          .join("") +
        "$",
    );
    return pattern.test(path);
  });
}

const nonCensusInvocations: [keyof typeof commands, RawArgs][] = [
  ["deprivation", raw(["W60WW"])],
  ["income", raw(["W60WW"])],
  ["broadband", raw(["W60WW"])],
  ["area-classification", raw(["W60WW"])],
  ["postcode-details", raw(["W60WW"])],
  ["council-tax", raw(["Flat 1, Invermead Close, London, W6 0WW"])],
  ["flood-risk", raw(["W60WW"], { "api-version": ["1"] })],
  ["flood-risk", raw(["W60WW"])],
  ["crime-rate", raw(["W60WW"])],
  ["crime-history", raw(["W60WW"])],
  ["crime-monthly", raw(["W60WW"])],
  ["crime-nearby", raw(["W60WW"])],
  ["restaurants", raw(["W60WW"])],
  ["groceries", raw(["W60WW"])],
  ["schools", raw(["W60WW"])],
  ["green-spaces", raw(["W60WW"])],
  ["bus-stops", raw(["W60WW"])],
  ["rail-stations", raw(["W60WW"])],
  ["london-stations", raw(["W60WW"])],
  ["roads", raw(["W60WW"])],
  ["noise-sources", raw(["W60WW"])],
  ["planning", raw(["W60WW"])],
  ["planning-details", raw(["412d4ea97ea12574b24706899f257ebc"])],
  ["planning-tile", raw(["17", "65444", "43587"])],
  ["overlay-crime", raw(["W60WW"])],
  ["overlay-flood", raw(["W60WW"])],
  ["overlay-noise", raw(["W60WW"])],
];

Deno.test("every OpenAPI operation is reachable through the CLI", async () => {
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
    `OpenAPI paths not reachable through any CLI command: ${
      missing.join(", ")
    }`,
  );
  assertEquals(covered.size, templates.length);
});

Deno.test("census dataset table matches the OpenAPI area_type enums", async () => {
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

Deno.test("census area-type reaches the request for every allowed value", async () => {
  // Spot-check one dataset per breadth tier with every allowed area type.
  for (const name of ["tenure", "industry", "main-language-detailed"]) {
    for (const areaType of censusDatasets[name].areaTypes) {
      const { requests } = await runCommand(
        commands["census"],
        raw([name, "W60WW"], { "area-type": [areaType] }),
      );
      assertEquals(requests[0].url.searchParams.get("area_type"), areaType);
    }
  }
});
