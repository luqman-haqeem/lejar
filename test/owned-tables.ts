/**
 * Every table that holds an Owner's rows, and whether the Data export carries it. A new table must be added
 * here, deciding both: the Account deletion tests check this list against the schema and that deletion
 * empties every table on it, and the Data export test checks that every exported table shows in data.json.
 * Account deletion and Data export keep their own SQL; this list is the safety net (ADR 0004).
 */
export const OWNED_TABLES = {
  vehicles: { exported: true },
  service_items: { exported: true },
  services: { exported: true },
  service_lines: { exported: true },
  odometer_readings: { exported: true },
  categories: { exported: true },
  users: { exported: false, why: "the Google sign-in behind the account, not something the Owner entered" },
  reminder_marks: { exported: false, why: "bookkeeping: which Due statuses a Reminder already told" },
  reminder_devices: { exported: false, why: "bookkeeping: push subscriptions for the Owner's browsers" },
  photo_uploads: { exported: false, why: "bookkeeping: how many photos the Owner uploaded today, for the daily limit" },
  reminder_runs: { exported: false, why: "bookkeeping: the last day a Reminder run handled the Owner" },
} as const satisfies Record<string, { exported: true } | { exported: false; why: string }>;

export type OwnedTable = keyof typeof OWNED_TABLES;

export type ExportedTable = {
  [T in OwnedTable]: (typeof OWNED_TABLES)[T]["exported"] extends true ? T : never;
}[OwnedTable];

export const ownedTables = Object.keys(OWNED_TABLES) as OwnedTable[];

export const exportedTables = ownedTables.filter((t) => OWNED_TABLES[t].exported) as ExportedTable[];
