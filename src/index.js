import "dotenv/config";
import express from "express";
import { timingSafeEqual } from "node:crypto";
import { initDb, pool } from "./db.js";
import { hashDevice } from "./keys.js";
import { startBot } from "./bot.js";

const app = express();
app.use(express.json({ limit: "16kb" }));

function secretOk(req) {
  const expected = process.env.API_SECRET || "";
  const got = req.header("x-api-secret") || "";
  if (!expected || !got) return false;
  const a = Buffer.from(expected), b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
}
app.get("/health", (_req, res) => res.json({ ok: true, service: "lightning-license-platform" }));

app.post("/api/activate", async (req, res) => {
  try {
    const { key, deviceId } = req.body || {};
    if (typeof key !== "string" || typeof deviceId !== "string" || key.length > 100 || deviceId.length < 8 || deviceId.length > 256)
      return res.status(400).json({ ok: false, error: "invalid_request" });
    const result = await pool.query("SELECT * FROM licenses WHERE license_key=$1", [key.trim().toUpperCase()]);
    if (!result.rowCount) return res.status(404).json({ ok: false, error: "key_not_found" });
    const lic = result.rows[0];
    if (lic.status !== "active") return res.status(403).json({ ok: false, error: "key_revoked" });
    if (lic.expires_at && new Date(lic.expires_at) <= new Date()) return res.status(403).json({ ok: false, error: "key_expired" });
    const device = hashDevice(deviceId);
    const exists = await pool.query("SELECT id FROM license_devices WHERE license_id=$1 AND device_hash=$2", [lic.id, device]);
    if (!exists.rowCount) {
      const count = await pool.query("SELECT COUNT(*)::int AS n FROM license_devices WHERE license_id=$1", [lic.id]);
      if (count.rows[0].n >= lic.max_devices) return res.status(403).json({ ok: false, error: "device_limit_reached" });
      await pool.query("INSERT INTO license_devices(license_id,device_hash) VALUES($1,$2)", [lic.id, device]);
    } else {
      await pool.query("UPDATE license_devices SET last_seen=NOW() WHERE license_id=$1 AND device_hash=$2", [lic.id, device]);
    }
    return res.json({ ok: true, product: lic.product, expiresAt: lic.expires_at, maxDevices: lic.max_devices });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ ok: false, error: "server_error" });
  }
});

app.post("/api/verify", async (req, res) => {
  try {
    if (!secretOk(req)) return res.status(401).json({ ok: false, error: "unauthorized" });
    const { key, deviceId } = req.body || {};
    if (typeof key !== "string" || typeof deviceId !== "string") return res.status(400).json({ ok: false, error: "invalid_request" });
    const r = await pool.query(
      `SELECT l.product,l.status,l.expires_at,l.max_devices, d.id AS device_id
       FROM licenses l LEFT JOIN license_devices d ON d.license_id=l.id AND d.device_hash=$2
       WHERE l.license_key=$1`,
      [key.trim().toUpperCase(), hashDevice(deviceId)]
    );
    if (!r.rowCount) return res.status(404).json({ ok: false, error: "key_not_found" });
    const x = r.rows[0];
    const valid = x.status === "active" && x.device_id && (!x.expires_at || new Date(x.expires_at) > new Date());
    if (valid) await pool.query("UPDATE license_devices SET last_seen=NOW() WHERE id=$1", [x.device_id]);
    return res.json({ ok: Boolean(valid), error: valid ? null : x.status !== "active" ? "key_revoked" : "not_activated_or_expired", product: x.product });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ ok: false, error: "server_error" });
  }
});

const port = Number(process.env.PORT || 10000);
await initDb();
await startBot();
app.listen(port, "0.0.0.0", () => console.log(`API listening on ${port}`));

process.on("SIGTERM", async () => { await pool.end(); process.exit(0); });
