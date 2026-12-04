// The desktop app's settings. An app opened from Finder gets no .env files and almost no
// environment, so the server's variables come from a JSON file in the app's Application
// Support folder: { "MONGODB_URI": "mongodb://localhost:27017/<database>", ... }.
import fs from "node:fs";
import path from "node:path";

export const CONFIG_FILE = "config.json";

/** Written on first run. Always names a database: an address without one silently uses `test`. */
export const DEFAULT_CONFIG = { MONGODB_URI: "mongodb://localhost:27017/tracker_desktop" };

const ALLOWED = /^(MONGODB_URI|TZ|AUTH_[A-Z0-9_]+|EDGECTL_[A-Z0-9_]+)$/;

/**
 * The server variables in a parsed config file. Only the names the server reads are passed on,
 * so a stray key cannot change how Node or Next itself runs (NODE_OPTIONS, PORT, NODE_ENV).
 * Returns { env } or { problem }.
 */
export function serverEnv(parsed) {
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { problem: "The file must hold one JSON object of names and values" };
  }
  const env = {};
  for (const [name, value] of Object.entries(parsed)) {
    if (!ALLOWED.test(name)) return { problem: `"${name}" is not a setting this app reads` };
    if (typeof value !== "string") return { problem: `"${name}" must be a text value in quotes` };
    if (value.trim() !== "") env[name] = value;
  }
  if (!env.MONGODB_URI) return { problem: "MONGODB_URI is missing" };
  return { env };
}

/** Reads the config file, writing the default one first if there is none. */
export function loadConfig(file) {
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(DEFAULT_CONFIG, null, 2) + "\n", { mode: 0o600 });
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    return { problem: `It is not valid JSON (${error.message})` };
  }
  return serverEnv(parsed);
}
