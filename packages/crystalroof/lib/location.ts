import { z } from "zod";

const POSTCODE = /^[A-Za-z]{1,2}\d[A-Za-z\d]?\s?\d[A-Za-z]{2}$/;
const COORDINATES = /^(-?\d{1,3}(?:\.\d+)?),\s?(-?\d{1,3}(?:\.\d+)?)$/;
const UPRN = /^uprn\d{1,12}$/i;

function checkCoordinates(
  value: string,
  ctx: z.core.$RefinementCtx,
): boolean {
  const match = COORDINATES.exec(value);
  if (match === null) {
    return false;
  }
  const [latitude, longitude] = [Number(match[1]), Number(match[2])];
  if (latitude < -90 || latitude > 90) {
    ctx.addIssue({
      code: "custom",
      message: `latitude ${match[1]} is out of range (-90 to 90)`,
    });
  }
  if (longitude < -180 || longitude > 180) {
    ctx.addIssue({
      code: "custom",
      message: `longitude ${match[2]} is out of range (-180 to 180)`,
    });
  }
  return true;
}

/** Postcode, `lat,long` coordinates, or a `uprn12345678` property reference. */
export const locationSchema = z.string().superRefine((value, ctx) => {
  if (POSTCODE.test(value) || UPRN.test(value)) {
    return;
  }
  if (!checkCoordinates(value, ctx)) {
    ctx.addIssue({
      code: "custom",
      message:
        `"${value}" is not a full UK postcode (e.g. "W6 0WW"), coordinates in <lat>,<long> format (e.g. 51.496105,-0.242921), or a UPRN (e.g. uprn34134534)`,
    });
  }
});

/** Like locationSchema, but for methods that do not accept UPRNs. */
export const postcodeOrCoordinatesSchema = z.string().superRefine(
  (value, ctx) => {
    if (POSTCODE.test(value)) {
      return;
    }
    if (!checkCoordinates(value, ctx)) {
      ctx.addIssue({
        code: "custom",
        message:
          `"${value}" is not a full UK postcode (e.g. "W6 0WW") or coordinates in <lat>,<long> format (e.g. 51.496105,-0.242921); this method does not accept UPRNs`,
      });
    }
  },
);
