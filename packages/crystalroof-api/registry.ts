import type { CommandDescriptor } from "@hometool/cli/command";
import { censusCommand } from "./commands/census.ts";
import {
  crimeHistory,
  crimeMonthly,
  crimeNearby,
  crimeRate,
} from "./commands/crime.ts";
import {
  overlayCrime,
  overlayFlood,
  overlayNoise,
} from "./commands/overlays.ts";
import {
  busStops,
  greenSpaces,
  groceries,
  londonStations,
  noiseSources,
  railStations,
  restaurants,
  roads,
  schools,
} from "./commands/places.ts";
import {
  planning,
  planningDetails,
  planningTile,
} from "./commands/planning.ts";
import {
  areaClassification,
  broadband,
  councilTax,
  deprivation,
  floodRisk,
  income,
  postcodeDetails,
} from "./commands/property.ts";

export const commands = {
  // Area statistics
  "census": censusCommand,
  "deprivation": deprivation,
  "income": income,
  "area-classification": areaClassification,
  // Property and location lookups
  "council-tax": councilTax,
  "postcode-details": postcodeDetails,
  "broadband": broadband,
  "flood-risk": floodRisk,
  // Crime
  "crime-rate": crimeRate,
  "crime-history": crimeHistory,
  "crime-monthly": crimeMonthly,
  "crime-nearby": crimeNearby,
  // What's nearby
  "restaurants": restaurants,
  "groceries": groceries,
  "schools": schools,
  "green-spaces": greenSpaces,
  "bus-stops": busStops,
  "rail-stations": railStations,
  "london-stations": londonStations,
  "roads": roads,
  "noise-sources": noiseSources,
  // Planning applications
  "planning": planning,
  "planning-details": planningDetails,
  "planning-tile": planningTile,
  // Map overlays
  "overlay-crime": overlayCrime,
  "overlay-flood": overlayFlood,
  "overlay-noise": overlayNoise,
} satisfies Record<string, CommandDescriptor>;
