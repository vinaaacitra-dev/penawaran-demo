import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, "..");
export const ENV_FILE = path.join(ROOT, ".env");
export const STATE_FILE = path.join(ROOT, "deployments.json");
export const REPO_FILE = "deployments.json";

try {
  process.loadEnvFile(ENV_FILE);
} catch {}

export const env = {
  vercelToken: process.env.VERCEL_TOKEN || "",
  githubToken: process.env.GITHUB_TOKEN || "",
  githubUser: process.env.GITHUB_USER || "",
  githubRepo: process.env.GITHUB_REPO || "penawaran-demo",
};

export function saveEnv(key, value) {
  let text = "";
  try {
    text = fs.readFileSync(ENV_FILE, "utf8");
  } catch {}
  const re = new RegExp(`^${key}=.*$`, "m");
  text = re.test(text)
    ? text.replace(re, `${key}=${value}`)
    : `${text.trimEnd()}${text.trimEnd() ? "\n" : ""}${key}=${value}\n`;
  fs.writeFileSync(ENV_FILE, text);
  process.env[key] = value;
}

export function readLocalState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  } catch {
    return { deployments: [] };
  }
}

export function writeLocalState(state) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + "\n");
}

let cachedTeamId;

export async function vercel(pathname, opts = {}) {
  const { method = "GET", body, query = {}, raw = false } = opts;
  const url = new URL(`https://api.vercel.com${pathname}`);
  if (cachedTeamId === undefined) {
    try {
      const u = await fetch("https://api.vercel.com/v2/user", {
        headers: { Authorization: `Bearer ${env.vercelToken}` },
      }).then((r) => r.json());
      cachedTeamId = u.user?.defaultTeamId || "";
    } catch {
      cachedTeamId = "";
    }
  }
  if (cachedTeamId && !("teamId" in query)) query.teamId = cachedTeamId;
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  }
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${env.vercelToken}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    const msg = data?.error?.message || data?.message || text || `HTTP ${res.status}`;
    throw new Error(`Vercel ${method} ${pathname}: ${msg}`);
  }
  return raw ? text : data;
}

export function githubRepoInfo() {
  const repository = process.env.GITHUB_REPOSITORY;
  if (repository && repository.includes("/")) {
    const [owner, repo] = repository.split("/");
    return { owner, repo };
  }
  return { owner: env.githubUser, repo: env.githubRepo };
}

export async function github(pathname, opts = {}) {
  const { method = "GET", body, repoInfo } = opts;
  const { owner, repo } = repoInfo || githubRepoInfo();
  const url = `https://api.github.com/repos/${owner}/${repo}${pathname}`;
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${env.githubToken}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "penawaran-demo",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  return { ok: res.ok, status: res.status, data };
}

export async function readRepoState() {
  const r = await github(`/contents/${REPO_FILE}`);
  if (r.status === 404) return { state: { deployments: [] }, sha: null, exists: false };
  if (!r.ok) throw new Error(`GitHub baca ${REPO_FILE}: ${r.data.message || r.status}`);
  const content = Buffer.from(r.data.content || "", "base64").toString("utf8");
  let state = { deployments: [] };
  try {
    state = JSON.parse(content);
  } catch {}
  if (!Array.isArray(state.deployments)) state.deployments = [];
  return { state, sha: r.data.sha, exists: true };
}

export async function writeRepoState(state, sha, message) {
  const content = Buffer.from(JSON.stringify(state, null, 2) + "\n", "utf8").toString("base64");
  const r = await github(`/contents/${REPO_FILE}`, {
    method: "PUT",
    body: { message, content, ...(sha ? { sha } : {}) },
  });
  if (!r.ok) throw new Error(`GitHub tulis ${REPO_FILE}: ${r.data.message || r.status}`);
  return r.data.content?.sha || sha;
}

export function slugify(text) {
  return String(text || "demo")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32) || "demo";
}

export function collectFiles(dir) {
  const out = [];
  function walk(current) {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        const rel = path.relative(dir, full).split(path.sep).join("/");
        out.push({
          file: rel,
          data: fs.readFileSync(full).toString("base64"),
          encoding: "base64",
        });
      }
    }
  }
  walk(dir);
  return out;
}

export function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) args[key] = true;
      else {
        args[key] = next;
        i++;
      }
    }
  }
  return args;
}

export function formatDuration(ms) {
  const abs = Math.abs(ms);
  const h = Math.floor(abs / 3600000);
  const m = Math.floor((abs % 3600000) / 60000);
  if (h > 0) return `${h}j ${m}m`;
  return `${m}m`;
}
