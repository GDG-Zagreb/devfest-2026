import { FieldValue } from 'firebase-admin/firestore';

/**
 * A tiny in-memory stand-in for the parts of Firestore the app uses (collection/doc get, create, update, set with
 * merge, delete, a one-field `where` + `count`, and write batches). Not a general emulator: just enough to run the
 * server actions for real and look at what they stored.
 */

type Data = Record<string, unknown>;

const isDelete = (value: unknown) => value instanceof FieldValue && value.isEqual(FieldValue.delete());

function applyUpdate(current: Data, update: Data): Data {
    const next = { ...current };
    for (const [key, value] of Object.entries(update)) {
        if (isDelete(value)) delete next[key];
        else next[key] = value;
    }
    return next;
}

export class FakeFirestore {
    readonly collections = new Map<string, Map<string, Data>>();
    /** Every write, in order, for assertions such as "nothing was written". */
    readonly writes: { op: string; path: string }[] = [];

    seed(collection: string, docs: Record<string, Data>) {
        const map = this.table(collection);
        for (const [id, data] of Object.entries(docs)) map.set(id, structuredClone(data));
        return this;
    }

    table(collection: string) {
        let map = this.collections.get(collection);
        if (!map) this.collections.set(collection, (map = new Map()));
        return map;
    }

    read(collection: string, id: string): Data | undefined {
        return this.collections.get(collection)?.get(id);
    }

    private snapshot(collection: string, id: string) {
        const data = this.read(collection, id);
        return { id, exists: data !== undefined, data: () => (data ? structuredClone(data) : undefined) };
    }

    private doc(collection: string, id: string) {
        return {
            id,
            get: async () => this.snapshot(collection, id),
            update: async (update: Data) => this.update(collection, id, update),
            set: async (data: Data, options?: { merge?: boolean }) => this.set(collection, id, data, options),
            create: async (data: Data) => this.create(collection, id, data),
            delete: async () => this.remove(collection, id),
        };
    }

    private update(collection: string, id: string, update: Data) {
        const map = this.table(collection);
        const current = map.get(id);
        if (!current) throw new Error(`NOT_FOUND: ${collection}/${id}`);
        map.set(id, applyUpdate(current, update));
        this.writes.push({ op: 'update', path: `${collection}/${id}` });
    }

    private set(collection: string, id: string, data: Data, options?: { merge?: boolean }) {
        const map = this.table(collection);
        map.set(id, options?.merge ? applyUpdate(map.get(id) ?? {}, data) : applyUpdate({}, data));
        this.writes.push({ op: 'set', path: `${collection}/${id}` });
    }

    private remove(collection: string, id: string) {
        // Like Firestore, deleting a document that does not exist is not an error.
        this.table(collection).delete(id);
        this.writes.push({ op: 'delete', path: `${collection}/${id}` });
    }

    private create(collection: string, id: string, data: Data) {
        const map = this.table(collection);
        if (map.has(id)) throw new Error(`ALREADY_EXISTS: ${collection}/${id}`);
        map.set(id, applyUpdate({}, data));
        this.writes.push({ op: 'create', path: `${collection}/${id}` });
    }

    collection(name: string) {
        const docs = (filter?: (data: Data) => boolean) =>
            Array.from(this.table(name).keys()).filter((id) => !filter || filter(this.read(name, id)!)).map((id) => this.snapshot(name, id));
        return {
            doc: (id: string) => this.doc(name, id),
            get: async () => ({ docs: docs() }),
            where: (field: string, op: string, value: unknown) => {
                if (op !== '==') throw new Error(`FakeFirestore only supports "==", got "${op}"`);
                const matching = () => docs((data) => data[field] === value);
                return {
                    get: async () => ({ docs: matching() }),
                    count: () => ({ get: async () => ({ data: () => ({ count: matching().length }) }) }),
                };
            },
        };
    }

    batch() {
        type Ref = ReturnType<FakeFirestore['doc']>;
        const pending: (() => Promise<void>)[] = [];
        return {
            create: (ref: Ref, data: Data) => void pending.push(() => ref.create(data)),
            update: (ref: Ref, data: Data) => void pending.push(() => ref.update(data)),
            set: (ref: Ref, data: Data, options?: { merge?: boolean }) => void pending.push(() => ref.set(data, options)),
            delete: (ref: Ref) => void pending.push(() => ref.delete()),
            // Writes apply in order when committed; nothing is written before that.
            commit: async () => {
                for (const run of pending) await run();
            },
        };
    }
}
