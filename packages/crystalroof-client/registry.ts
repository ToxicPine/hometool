import type { CommandDescriptor } from "@hometool/cli/command";
import { autosuggest } from "./commands/autosuggest.ts";
import { crime, crimeNearby } from "./commands/crime.ts";
import { geography } from "./commands/geography.ts";
import { sectionCommand } from "./commands/report_section.ts";

export const commands = {
  overview: sectionCommand("overview", "Fetch the website's overview report"),
  affluence: sectionCommand(
    "affluence",
    "Fetch income, deprivation, occupation and qualification data",
  ),
  amenities: sectionCommand(
    "amenities",
    "Fetch food, GP and pharmacy data around a postcode",
  ),
  demographics: sectionCommand(
    "demographics",
    "Fetch aggregate age, ethnicity, household and religion data",
  ),
  environment: sectionCommand(
    "environment",
    "Fetch flood geometry and air-pollution data",
  ),
  noise: sectionCommand("noise", "Fetch nearby sources of noise"),
  transport: sectionCommand(
    "transport",
    "Fetch PTAL, fare-zone and nearby-station data",
  ),
  schools: sectionCommand("schools", "Fetch schools around a postcode"),
  crime,
  "crime-nearby": crimeNearby,
  geography,
  autosuggest,
} satisfies Record<string, CommandDescriptor>;
