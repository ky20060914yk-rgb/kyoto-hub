// One-off migration: delete the legacy `email` field from every `users`
// document (2026-12-21 security fix). Firebase Auth remains the source of
// truth for addresses; nothing in the Next.js app reads users.email.
//
// Auth: Application Default Credentials (see seed_courses.mjs header).
//
// Usage:
//   node remove_user_emails.mjs --project kyodai-sns            # dry run (default)
//   node remove_user_emails.mjs --project kyodai-sns --apply    # actually delete

import { readFile } from 'node:fs/promises';
import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

const args = process.argv.slice(2);
const pi = args.indexOf('--project');
const projectId = (pi >= 0 ? args[pi + 1] : undefined) || process.env.GCLOUD_PROJECT;
const apply = args.includes('--apply');
if (!projectId) { console.error('missing --project'); process.exit(1); }

const keyPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
initializeApp({
  projectId,
  credential: keyPath ? cert(JSON.parse(await readFile(keyPath, 'utf-8'))) : applicationDefault(),
});
const db = getFirestore();

const snap = await db.collection('users').get();
const targets = snap.docs.filter((d) => 'email' in d.data());
console.log(`${snap.size} user docs, ${targets.length} with an email field (apply=${apply})`);

if (!apply) {
  console.log('dry run only; re-run with --apply to delete the field');
  process.exit(0);
}

for (let i = 0; i < targets.length; i += 400) {
  const batch = db.batch();
  for (const d of targets.slice(i, i + 400)) {
    batch.update(d.ref, { email: FieldValue.delete() });
  }
  await batch.commit();
  console.log(`  ${Math.min(i + 400, targets.length)}/${targets.length}`);
}
console.log('done');
