/**
 * One-off: copy the seed JSON into its Firestore collection. Firestore is the source of truth afterwards;
 * the JSON is not read by the live site.
 *
 *   node --env-file=.env.local scripts/seed-firestore.js                          # speakers, create missing docs only
 *   node --env-file=.env.local scripts/seed-firestore.js --collection=timetable   # json/timetable.json -> `timetable`
 *   ... --dry-run   show what would happen
 *   ... --force     overwrite existing docs (loses admin edits!)
 *
 * Credentials: FIREBASE_SERVICE_ACCOUNT (the key JSON on one line) or GOOGLE_APPLICATION_CREDENTIALS
 * (path to the key file). Never commit either.
 *
 * speakers: document id = slug of speakerName (e.g. "Senko Rašić" -> "senko-rasic"). `order` keeps the JSON
 * order, which decides display order and which speakers are featured.
 * timetable: document id = the item's own `id` (e.g. "ses-3fa9c27b01de"); `order` keeps the JSON order.
 */
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { cert, getApps, initializeApp, applicationDefault } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');
const force = args.has('--force');
const collectionName = (process.argv.find((arg) => arg.startsWith('--collection=')) ?? '--collection=speakers').split('=')[1];

const COLLECTIONS = {
    speakers: { file: 'speakers.json', key: 'speakers', id: (item) => slug(item.speakerName) },
    timetable: { file: 'timetable.json', key: 'items', id: (item) => item.id },
};

function credential() {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (raw) return cert(JSON.parse(raw));
    if (process.env.GOOGLE_APPLICATION_CREDENTIALS) return applicationDefault();
    throw new Error('Set FIREBASE_SERVICE_ACCOUNT (key JSON on one line) or GOOGLE_APPLICATION_CREDENTIALS (key file path).');
}

// Same mapping as slugify() in app/admin/actions.ts: letters like đ have no accent for NFD to strip.
const slug = (name) =>
    name
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .replace(/ł/g, 'l')
        .replace(/Ł/g, 'L')
        .replace(/ø/g, 'o')
        .replace(/Ø/g, 'O')
        .replace(/ß/g, 'ss')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

async function main() {
    const config = COLLECTIONS[collectionName];
    if (!config) throw new Error(`Unknown collection "${collectionName}". Use ${Object.keys(COLLECTIONS).join(' or ')}.`);

    const items = JSON.parse(readFileSync(path.join(__dirname, '..', 'json', config.file), 'utf8'))[config.key];

    const ids = items.map((item) => config.id(item));
    if (new Set(ids).size !== ids.length) throw new Error('Two items produce the same document id.');

    if (!getApps().length) initializeApp({ credential: credential(), projectId: 'devfesthr-2026' });
    const collection = getFirestore().collection(collectionName);

    for (const [index, item] of items.entries()) {
        const ref = collection.doc(ids[index]);
        const exists = (await ref.get()).exists;

        if (exists && !force) {
            console.log(`skip    ${ids[index]} (already exists)`);
            continue;
        }
        console.log(`${dryRun ? 'would ' : ''}${exists ? 'replace' : 'create '} ${ids[index]}`);
        if (!dryRun) await ref.set({ ...item, order: index });
    }
}

main().catch((error) => {
    console.error(error.message);
    process.exit(1);
});
