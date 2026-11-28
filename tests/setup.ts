import { vi } from 'vitest';

// next/cache only works inside the Next runtime. Here the cache is a pass-through and the invalidation
// calls are spies, so tests can assert that a write expires the right tag/path.
vi.mock('next/cache', () => ({
    unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
    updateTag: vi.fn(),
    revalidateTag: vi.fn(),
    revalidatePath: vi.fn(),
}));
