import {
  env,
  vercel,
  readRepoState,
  writeRepoState,
  readLocalState,
  writeLocalState,
} from "./lib.mjs";

const REMOTE = Boolean(env.githubToken && (process.env.GITHUB_REPOSITORY || env.githubUser));

async function main() {
  let state, sha;
  if (REMOTE) {
    ({ state, sha } = await readRepoState());
  } else {
    state = readLocalState();
  }

  const now = Date.now();
  let changed = false;
  const deleted = [];

  for (const item of state.deployments) {
    if (item.status !== "active") continue;
    if (new Date(item.expiresAt).getTime() > now) continue;

    try {
      await vercel(`/v9/projects/${encodeURIComponent(item.project)}`, { method: "DELETE" });
      item.status = "deleted";
      item.deletedAt = new Date(now).toISOString();
      changed = true;
      deleted.push(item.project);
      console.log(`[hapus] ${item.project} (${item.label || "-"}) selesai`);
    } catch (err) {
      const msg = String(err.message || err);
      if (/not_found|not found|404/i.test(msg)) {
        item.status = "deleted";
        item.deletedAt = new Date(now).toISOString();
        changed = true;
        deleted.push(item.project);
        console.log(`[hapus] ${item.project} sudah tidak ada di Vercel`);
      } else {
        console.error(`[gagal] ${item.project}: ${msg}`);
      }
    }
  }

  if (changed) {
    if (REMOTE) {
      await writeRepoState(state, sha, `chore: hapus ${deleted.length} demo expired`);
    } else {
      writeLocalState(state);
    }
    console.log(`Selesai. ${deleted.length} demo dihapus.`);
  } else {
    console.log("Tidak ada demo yang expired.");
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
