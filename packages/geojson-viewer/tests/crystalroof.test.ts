import { describe, expect, it } from "vitest";
import {
  CRYSTAL_ROOF_DATASETS,
  crystalRoofDatasetSummaries,
  crystalRoofMetricDefinition,
} from "../src/shared/crystalroof.ts";

describe("CrystalRoof raster catalogue", () => {
  it("has unique, route-safe metric ids and every summary resolves", () => {
    const summaries = crystalRoofDatasetSummaries();
    const ids = summaries.flatMap((dataset) =>
      dataset.metrics.map((metric) => metric.id)
    );

    expect(summaries).toHaveLength(13);
    expect(ids).toHaveLength(93);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => /^[a-z-]+--[A-Za-z0-9_]+$/.test(id))).toBe(true);
    expect(ids.every((id) => crystalRoofMetricDefinition(id) !== undefined))
      .toBe(true);
  });

  it("keeps upstream paths out of the browser bootstrap", () => {
    expect(JSON.stringify(crystalRoofDatasetSummaries())).not.toContain(
      "pathTemplate",
    );
  });

  it("matches representative paths derived from each report implementation", () => {
    const paths = new Map(
      CRYSTAL_ROOF_DATASETS.flatMap((dataset) =>
        dataset.metrics.map((metric) =>
          [metric.id, metric.pathTemplate] as const
        )
      ),
    );

    expect(paths.get("deprivation--educationSkillsAndTraining")).toBe(
      "deprivation_england_educationSkillsAndTraining/v2",
    );
    expect(paths.get("crime--type_3")).toBe(
      "crime_v2_type_3/$crimeMonth",
    );
    expect(paths.get("religion--noReligion")).toBe(
      "religion_noReligion/census2021_v2",
    );
    expect(paths.get("air-quality--pm25")).toBe("air_pollution_pm25/v1");
    expect(paths.get("noise--aircraft")).toBe("noise_aircraft_england/v1");
  });
});
