/**
 * One-off: copy json/speakers.json into the Firestore `speakers` collection.
 *
 *   node --env-file=.env.local scripts/seed-firestore.js             # create missing docs only
 *   node --env-file=.env.local scripts/seed-firestore.js --dry-run   # show what would happen
 *   node --env-file=.env.local scripts/seed-firestore.js --force     # overwrite existing docs (loses admin edits!)
 *
 * Credentials: FIREBASE_SERVICE_ACCOUNT (the key JSON on one line) or GOOGLE_APPLICATION_CREDENTIALS
 * (path to the key file). Never commit either.
 *
 * Document id = slug of speakerName (e.g. "Senko Rašić" -> "senko-rasic"). `order` keeps the JSON order,
 * which decides display order and which speakers are featured.
 */
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { cert, getApps, initializeApp, applicationDefault } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');
const force = args.has('--force');

function credential() {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (raw) return cert(JSON.parse(raw));
    if (process.env.GOOGLE_APPLICATION_CREDENTIALS) return applicationDefault();
    throw new Error('Set FIREBASE_SERVICE_ACCOUNT (key JSON on one line) or GOOGLE_APPLICATION_CREDENTIALS (key file path).');
}

const slug = (name) =>
    name
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

async function main() {
    const speakers = JSON.parse(readFileSync(path.join(__dirname, '..', 'json', 'speakers.json'), 'utf8')).speakers;

    const ids = speakers.map((speaker) => slug(speaker.speakerName));
    if (new Set(ids).size !== ids.length) throw new Error('Two speakers produce the same document id.');

    if (!getApps().length) initializeApp({ credential: credential(), projectId: 'devfesthr-2026' });
    const collection = getFirestore().collection('speakers');

    for (const [index, speaker] of speakers.entries()) {
        const ref = collection.doc(ids[index]);
        const exists = (await ref.get()).exists;

        if (exists && !force) {
            console.log(`skip    ${ids[index]} (already exists)`);
            continue;
        }
        console.log(`${dryRun ? 'would ' : ''}${exists ? 'replace' : 'create '} ${ids[index]}`);
        if (!dryRun) await ref.set({ ...speaker, order: index });
    }
}

main().catch((error) => {
    console.error(error.message);
    process.exit(1);
});
