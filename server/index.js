import cors from "cors";
import express from "express";
import pg from "pg";

const { Pool } = pg;

const app = express();
const port = Number(process.env.API_PORT || 3001);
const minimumStateClientVersion = "2026-06-27-24";

const pool = new Pool({
  host: process.env.POSTGRES_HOST || "postgres",
  port: Number(process.env.POSTGRES_PORT || 5432),
  database: process.env.POSTGRES_DB || "qa_module",
  user: process.env.POSTGRES_USER || "qa_module",
  password: process.env.POSTGRES_PASSWORD || "qa_module"
});

app.use(cors());
app.use(express.json({ limit: "5mb" }));

async function ensureStateTable() {
  await pool.query(`
    create table if not exists app_state_store (
      state_key text primary key,
      payload jsonb not null default '{}'::jsonb,
      updated_at timestamptz not null default now()
    );
  `);
}

app.get("/api/health", async (_req, res) => {
  try {
    await pool.query("select 1");
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ ok: false, error: String(error) });
  }
});

app.get("/api/state", async (_req, res) => {
  try {
    const result = await pool.query(
      "select payload, updated_at from app_state_store where state_key = $1",
      ["main"]
    );
    if (!result.rows.length) {
      return res.json({ payload: null, updatedAt: null });
    }
    res.json({
      payload: result.rows[0].payload,
      updatedAt: result.rows[0].updated_at
    });
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

function normalizeText(value) {
  return String(value || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function normalizeFolderPath(value) {
  const text = normalizeText(value) || "/";
  const withSlash = text.startsWith("/") ? text : `/${text}`;
  return withSlash.replace(/\/+/g, "/").replace(/\/$/, "") || "/";
}

function isFolderPathWithin(childPath, parentPath) {
  const child = normalizeFolderPath(childPath);
  const parent = normalizeFolderPath(parentPath);
  return parent === "/" || child === parent || child.startsWith(`${parent}/`);
}

function caseSearchText(row) {
  return [
    row?.key,
    row?.version,
    row?.title,
    normalizeText(row?.typeHtml),
    row?.priority,
    row?.owner,
    normalizeText(row?.resultHtml),
    row?.folderName,
    row?.folderPath
  ].join(" ").toLowerCase();
}

function sortCaseRows(rows, sortMode) {
  const priorityRank = { Critical: 5, High: 4, Normal: 3, Medium: 3, Low: 2, "Super Low": 1 };
  rows.sort((a, b) => {
    if (sortMode === "name") return normalizeText(a?.title).localeCompare(normalizeText(b?.title));
    if (sortMode === "owner") return normalizeText(a?.owner).localeCompare(normalizeText(b?.owner));
    if (sortMode === "priority") return (priorityRank[normalizeText(b?.priority)] || 0) - (priorityRank[normalizeText(a?.priority)] || 0);
    return normalizeText(a?.key).localeCompare(normalizeText(b?.key));
  });
}

app.get("/api/test-cases", async (_req, res) => {
  try {
    const requestedPage = Math.max(1, Number(_req.query.page || 1));
    const rawPageSize = String(_req.query.pageSize || "").toLowerCase();
    const requestedPageSize = rawPageSize === "all" ? 0 : Number(rawPageSize || 0);
    const search = normalizeText(_req.query.search).toLowerCase();
    const folderPath = normalizeFolderPath(_req.query.folderPath || "/");
    const filter = normalizeText(_req.query.filter || "all").toLowerCase();
    const sort = normalizeText(_req.query.sort || "key").toLowerCase();
    const result = await pool.query(
      "select payload, updated_at from app_state_store where state_key = $1",
      ["main"]
    );
    const payload = result.rows[0]?.payload || {};
    const caseRows = Array.isArray(payload.caseRows) ? payload.caseRows : [];
    const caseProfiles = payload.caseProfiles || {};
    const filteredRows = caseRows.filter((row) => {
      if (row?.archived === true) return false;
      const text = caseSearchText(row);
      const matchesSearch = !search || text.includes(search);
      const matchesFolder = folderPath === "/" || isFolderPathWithin(row?.folderPath || row?.folderName || "/", folderPath);
      const matchesFilter =
        filter === "all" ||
        (filter === "mine" && text.includes("maria")) ||
        (filter === "ai" && text.includes("ai approved")) ||
        (filter === "unassigned" && text.includes("unassigned")) ||
        (filter === "high" && text.includes("high"));
      return matchesSearch && matchesFolder && matchesFilter;
    });
    sortCaseRows(filteredRows, sort);
    const pageSize = requestedPageSize > 0 ? requestedPageSize : filteredRows.length || 0;
    const totalPages = pageSize ? Math.max(1, Math.ceil(filteredRows.length / pageSize)) : 1;
    const page = Math.min(requestedPage, totalPages);
    const start = pageSize ? (page - 1) * pageSize : 0;
    const pagedRows = pageSize ? filteredRows.slice(start, start + pageSize) : filteredRows;
    res.json({
      items: pagedRows.map((row) => ({
        ...row,
        profile: row?.key ? caseProfiles[row.key] || null : null
      })),
      total: filteredRows.length,
      page,
      pageSize: pageSize || filteredRows.length,
      totalPages,
      updatedAt: result.rows[0]?.updated_at || null
    });
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

app.put("/api/state", async (req, res) => {
  try {
    const clientVersion = String(req.get("x-qa-client-version") || "");
    if (clientVersion < minimumStateClientVersion) {
      return res.status(409).json({
        ok: false,
        error: "Stale client rejected. Refresh the app to load the latest QA module."
      });
    }

    const payload = req.body?.payload ?? {};
    const result = await pool.query(
      `
        insert into app_state_store (state_key, payload, updated_at)
        values ($1, $2::jsonb, now())
        on conflict (state_key)
        do update set payload = excluded.payload, updated_at = now()
        returning updated_at
      `,
      ["main", JSON.stringify(payload)]
    );
    res.json({ ok: true, updatedAt: result.rows[0].updated_at });
  } catch (error) {
    res.status(500).json({ ok: false, error: String(error) });
  }
});

ensureStateTable()
  .then(() => {
    app.listen(port, "0.0.0.0", () => {
      console.log(`API listening on http://0.0.0.0:${port}`);
    });
  })
  .catch((error) => {
    console.error("Failed to start API:", error);
    process.exit(1);
  });
