/**
 * Shared cache of decoded image elements (label pixmaps, overlay bitmaps),
 * keyed by `src`.
 *
 * Why cache: an image element is recorded the instant its `src` is set, so the
 * draw that follows runs while the bitmap is still decoding and `drawImage`
 * silently paints nothing. Reusing the decoded element across rebuilds avoids
 * that blank frame; {@link onImageLoad} lets a backend repaint when a fresh
 * decode lands.
 *
 * Why leases: in node-canvas a decoded `Image` keeps its bitmap in native
 * memory V8 doesn't account for, so simply dropping an evicted element from
 * the cache leaks it for a long time (issue #43). The bitmap is released
 * explicitly (`src = ""`) — but only once nothing can still draw it. Every
 * scene that records an image holds it through an {@link ImageLease}; an
 * evicted element stays alive (and drawable) until the last lease holding it
 * is released, then its bitmap is freed. Elements acquired without a lease
 * (public `shapeToRecording` callers) are never force-released, only dropped.
 */

import Konva from "konva";

type ImageElement = HTMLImageElement | any;

interface Entry {
    readonly src: string;
    readonly image: ImageElement;
    /** Leases that recorded this element and may still draw it. */
    readonly leases: Set<ImageLease>;
    /** Handed out without a lease at least once — owner unknown, never release. */
    untracked: boolean;
    /** Dropped from the LRU; released as soon as the last lease lets go. */
    evicted: boolean;
}

/** Maximum number of elements kept for reuse (LRU). */
export const MAX_CACHED_IMAGES = 128;

/** LRU order: first key is the least recently used. */
const cache = new Map<string, Entry>();
/** Evicted entries some lease still holds, by src. */
const retained = new Map<string, Entry>();

const imageLoadListeners = new Set<() => void>();

/**
 * Subscribe to "an image finished decoding" — backends repaint on it so a
 * shape recorded before the decode is not left blank. Returns an unsubscribe.
 */
export function onImageLoad(listener: () => void): () => void {
    imageLoadListeners.add(listener);
    return () => {
        imageLoadListeners.delete(listener);
    };
}

/**
 * A scope of image use — typically "the current scene" or "this overlay's
 * last render". Images acquired under a lease stay drawable until
 * {@link release}; after that, any of them already evicted from the cache has
 * its bitmap freed. A lease can be reused after release.
 */
export class ImageLease {
    private readonly entries = new Set<Entry>();

    /** @internal */
    hold(entry: Entry): void {
        this.entries.add(entry);
        entry.leases.add(this);
    }

    /** Stop holding every image acquired under this lease. */
    release(): void {
        for (const entry of this.entries) {
            entry.leases.delete(this);
            if (entry.evicted && entry.leases.size === 0) disposeEntry(entry);
        }
        this.entries.clear();
    }

    /** Number of images currently held (for tests / diagnostics). */
    get size(): number {
        return this.entries.size;
    }
}

/**
 * Get the (possibly still decoding) element for `src`, creating it on a miss.
 * When `lease` is given the element is guaranteed to stay drawable until the
 * lease is released, even if it is evicted from the cache meanwhile.
 */
export function acquireImage(src: string, lease?: ImageLease): ImageElement {
    let entry = cache.get(src);
    if (entry) {
        // LRU touch.
        cache.delete(src);
        cache.set(src, entry);
    } else if ((entry = retained.get(src))) {
        // Evicted but still held by a live scene — revive instead of decoding
        // a second copy.
        retained.delete(src);
        entry.evicted = false;
        insert(entry);
    } else {
        const image = createElement(src);
        if (!image) return image;
        entry = {src, image, leases: new Set(), untracked: false, evicted: false};
        insert(entry);
        if (lease) lease.hold(entry);
        else entry.untracked = true;
        // Set src last: node-canvas may decode (and fire onerror) inline, and
        // the error handler has to find the entry to drop it.
        image.src = src;
        return image;
    }

    if (lease) lease.hold(entry);
    else entry.untracked = true;
    return entry.image;
}

/** Number of live (cached + retained) elements — for tests / diagnostics. */
export function imageCacheStats(): {cached: number; retained: number} {
    return {cached: cache.size, retained: retained.size};
}

/**
 * Drop every cached element, releasing the bitmaps of those no lease holds.
 * Leased ones are kept drawable until their lease is released.
 */
export function clearImageCache(): void {
    for (const entry of [...cache.values()]) evict(entry);
}

function insert(entry: Entry): void {
    while (cache.size >= MAX_CACHED_IMAGES) {
        const oldest = cache.values().next().value;
        if (!oldest) break;
        evict(oldest);
    }
    cache.set(entry.src, entry);
}

function evict(entry: Entry): void {
    if (cache.get(entry.src) === entry) cache.delete(entry.src);
    entry.evicted = true;
    if (entry.leases.size > 0) {
        retained.set(entry.src, entry);
    } else {
        disposeEntry(entry);
    }
}

function disposeEntry(entry: Entry): void {
    if (retained.get(entry.src) === entry) retained.delete(entry.src);
    if (cache.get(entry.src) === entry) cache.delete(entry.src);
    // An element someone took without a lease may still be drawn by them —
    // leave it for the GC.
    if (entry.untracked) return;
    const image = entry.image;
    image.onload = null;
    image.onerror = null;
    // Frees the decoded bitmap now. In node-canvas it lives in native memory
    // the GC doesn't see, so without this it is reclaimed late or never.
    image.src = "";
}

function createElement(src: string): ImageElement {
    const image = typeof Konva !== "undefined"
        ? Konva.Util.createImageElement()
        : (typeof Image !== "undefined" ? new Image() : null);
    if (!image) return image;

    image.onload = () => {
        for (const listener of imageLoadListeners) listener();
    };
    // A failed decode must not stay cached, or every later rebuild reuses the
    // broken element instead of retrying.
    image.onerror = () => {
        if (cache.get(src)?.image === image) cache.delete(src);
        if (retained.get(src)?.image === image) retained.delete(src);
    };
    return image;
}
