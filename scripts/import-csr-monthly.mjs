// Loads figures from the CSR & GA reports into the monthly overview. Run it once:
//   node scripts/import-csr-monthly.mjs <data.json>
// The data file holds internal details, so it is kept out of Git.
import { readFile } from "node:fs/promises";
import pg from "pg";
import { loadLocalEnv } from "./load-local-env.mjs";

await loadLocalEnv();
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required.");
if (!process.argv[2]) throw new Error("Usage: node scripts/import-csr-monthly.mjs <data.json>");

const data = JSON.parse(await readFile(process.argv[2], "utf8"));
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();

try {
  await client.query("BEGIN");
  // The lock stops two runs at the same time from both passing the empty check.
  const department = await client.query("SELECT id FROM departments WHERE code = 'CSR-GA' FOR UPDATE");
  if (!department.rowCount) throw new Error("Department CSR-GA was not found. Create it on the Departments page first.");
  const departmentId = department.rows[0].id;

  for (const table of ["csr_monthly_metrics", "csr_events", "csr_follow_ups", "csr_patrols", "csr_animal_sightings", "csr_grounds_jobs"]) {
    const existing = await client.query(`SELECT 1 FROM ${table} WHERE department_id = $1 LIMIT 1`, [departmentId]);
    if (existing.rowCount) throw new Error(`${table} already has records. Nothing was imported.`);
  }

  const insert = async (table, values) => {
    const columns = Object.keys(values);
    const result = await client.query(
      `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map((_, index) => `$${index + 1}`).join(", ")}) RETURNING id`,
      Object.values(values),
    );
    return result.rows[0].id;
  };

  for (const [index, row] of data.metrics.entries()) {
    await insert("csr_monthly_metrics", { department_id: departmentId, month: `${row.month}-01`, label: row.label, value: row.value, target: row.target, unit: row.unit, note: row.note, sort_order: index });
  }
  for (const row of data.events) await insert("csr_events", { department_id: departmentId, start_date: row.startDate, end_date: row.endDate, title: row.title, detail: row.detail });
  for (const row of data.followUps) await insert("csr_follow_ups", { department_id: departmentId, raised_date: row.raisedDate, title: row.title, detail: row.detail, responsible: row.responsible, is_safety: row.isSafety });
  for (const row of data.patrols) {
    const patrolId = await insert("csr_patrols", { department_id: departmentId, patrol_date: row.date, note: row.note });
    for (const finding of row.findings) await insert("csr_patrol_findings", { patrol_id: patrolId, ...finding });
  }
  for (const row of data.sightings) await insert("csr_animal_sightings", { department_id: departmentId, sighting_date: row.date, count: row.count, location: row.location, note: row.note });
  for (const row of data.jobs) await insert("csr_grounds_jobs", { department_id: departmentId, job_date: row.date, job: row.job, note: row.note });

  await client.query("COMMIT");
  console.log(`Imported ${Object.entries(data).map(([name, rows]) => `${rows.length} ${name}`).join(", ")}.`);
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  throw error;
} finally {
  await client.end();
}
