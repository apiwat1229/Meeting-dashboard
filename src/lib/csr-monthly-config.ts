// Shared by the server and the browser, so keep database access out of this file.
export const CSR_DEPARTMENT_CODE = "CSR-GA";

export const csrAreas = {
  ZONE_1: "Zone 1",
  ZONE_2: "Zone 2",
  ZONE_3: "Zone 3",
  ZONE_4: "Zone 4",
  RECYCLING: "Recycling",
  SLUDGE: "Sludge",
  STAFF: "Staff residence",
} as const;
export type CsrArea = keyof typeof csrAreas;

export const csrFindingCategories = {
  WASTE: "Waste and food scraps",
  SHARPS: "Knives, tools, nails",
  ELECTRICAL: "Electrical",
  STRUCTURE: "Structure and covers",
  TAPS: "Taps",
  CHEMICALS: "Chemicals",
  OTHER: "Other",
} as const;
export type CsrFindingCategory = keyof typeof csrFindingCategories;

export const csrAnimals = { DOG: "Dog", CAT: "Cat" } as const;
export type CsrAnimal = keyof typeof csrAnimals;

export const csrGroundsJobTypes = {
  POND_WATER: "Adjust pond water (KEEN)",
  POND_GRASS: "Cut grass at pond edge",
  SEDIMENT: "Remove floating sediment",
  DEAD_FISH: "Remove dead fish",
  WEED_KILLER: "Spray weed killer",
  WASTE: "Collect waste",
  OTHER: "Other",
} as const;
export type CsrGroundsJob = keyof typeof csrGroundsJobTypes;

export type CsrRecordKind = "metric" | "event" | "followUp" | "patrol" | "sighting" | "job";

export function keysOf<T extends object>(value: T) {
  return Object.keys(value) as Array<keyof T & string>;
}

export function isValidMonth(value: unknown): value is string {
  return typeof value === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(value);
}

export function shiftMonth(month: string, offset: number) {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 1 + offset, 1)).toISOString().slice(0, 7);
}

export function monthStart(month: string) {
  return `${month}-01`;
}

export function monthEnd(month: string) {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
}

/** The months ending with the given one, oldest first. */
export function monthsEnding(month: string, count: number) {
  return Array.from({ length: count }, (_, index) => shiftMonth(month, index - count + 1));
}

export function formatMonth(month: string, style: "long" | "short" = "long") {
  return new Intl.DateTimeFormat("en-GB", { month: style, timeZone: "UTC", ...(style === "long" ? { year: "numeric" } : {}) })
    .format(new Date(`${month}-01T00:00:00Z`));
}

export function monthName(month: string) {
  return new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
}

export function formatDay(dateKey: string) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${dateKey}T00:00:00Z`));
}
