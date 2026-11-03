import {beforeEach, describe, expect, it} from "vitest";
import {
    acquireImage,
    clearImageCache,
    ImageLease,
    imageCacheStats,
    MAX_CACHED_IMAGES,
} from "../src/render/imageCache";
import {shapeToRecording} from "../src/render/shapeToRecording";
import {MapRenderer} from "../src/rendering/MapRenderer";
import {createSettings} from "../src/types/Settings";
import {createTestMapReader} from "./helpers";

// A 1x1 transparent PNG — small enough that node-canvas decodes it inline.
const PNG_1PX = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const src = (n: number | string) => `${PNG_1PX}#${n}`;

/** Fill the cache with fresh, unleased images so everything older is evicted. */
function churn(tag: string): void {
    const lease = new ImageLease();
    for (let i = 0; i < MAX_CACHED_IMAGES; i++) acquireImage(src(`${tag}-${i}`), lease);
    lease.release();
}

const isReleased = (image: any) => !image.src;

describe("image cache — releasing evicted bitmaps (#43)", () => {
    beforeEach(() => {
        clearImageCache();
    });

    it("releases an evicted image nothing holds", () => {
        const lease = new ImageLease();
        const image = acquireImage(src("free"), lease);
        lease.release();
        expect(isReleased(image)).toBe(false); // still cached for reuse

        churn("a");
        expect(isReleased(image)).toBe(true);
        expect(image.onload).toBeNull();
        expect(imageCacheStats().retained).toBe(0);
    });

    it("keeps an evicted image drawable until its lease is released", () => {
        const lease = new ImageLease();
        const image = acquireImage(src("held"), lease);

        churn("b");
        expect(isReleased(image)).toBe(false);
        expect(imageCacheStats().retained).toBe(1);

        lease.release();
        expect(isReleased(image)).toBe(true);
        expect(imageCacheStats().retained).toBe(0);
    });

    it("keeps a scene with more images than the cache size intact", () => {
        const lease = new ImageLease();
        const images = Array.from({length: MAX_CACHED_IMAGES + 50}, (_, i) => acquireImage(src(`big-${i}`), lease));
        expect(images.every((image) => !isReleased(image))).toBe(true);

        lease.release();
        expect(images.slice(0, 50).every(isReleased)).toBe(true);
        expect(images.slice(50).some(isReleased)).toBe(false);
    });

    it("revives a retained image instead of decoding a second copy", () => {
        const lease = new ImageLease();
        const image = acquireImage(src("revive"), lease);
        churn("c");
        expect(acquireImage(src("revive"))).toBe(image);
        expect(imageCacheStats().retained).toBe(0);
        lease.release();
    });

    it("is LRU — a reused image survives churn that evicts colder ones", () => {
        const lease = new ImageLease();
        const hot = acquireImage(src("hot"), lease);
        const cold = acquireImage(src("cold"), lease);
        lease.release();
        for (let i = 0; i < MAX_CACHED_IMAGES - 2; i++) acquireImage(src(`fill-${i}`), lease);
        acquireImage(src("hot"), lease); // touch
        acquireImage(src("one-more"), lease); // evicts the LRU entry
        lease.release();
        expect(isReleased(cold)).toBe(true);
        expect(isReleased(hot)).toBe(false);
    });

    it("never force-releases images handed out without a lease", () => {
        const node = shapeToRecording({
            type: "group",
            x: 0,
            y: 0,
            children: [{type: "image", x: 0, y: 0, width: 1, height: 1, src: src("public")}],
        });
        const image = (node.commands[0] as any).image;
        churn("d");
        expect(isReleased(image)).toBe(false);
    });

    it("shapeToRecording holds images through the given lease", () => {
        const lease = new ImageLease();
        const node = shapeToRecording({
            type: "group",
            x: 0,
            y: 0,
            children: [{type: "image", x: 0, y: 0, width: 1, height: 1, src: src("leased")}],
        }, lease);
        const image = (node.commands[0] as any).image;
        expect(lease.size).toBe(1);
        churn("e");
        expect(isReleased(image)).toBe(false);
        lease.release();
        expect(isReleased(image)).toBe(true);
    });
});

describe("KonvaRenderBackend — image leases", () => {
    beforeEach(() => {
        clearImageCache();
    });

    function rendererWithImageOverlay(tag: string) {
        const renderer = new MapRenderer(createTestMapReader(), createSettings());
        renderer.drawArea(1, 0);
        let n = 0;
        const rendered: string[] = [];
        renderer.addSceneOverlay("img", {
            render: () => {
                const s = src(`${tag}-${n++}`);
                rendered.push(s);
                return {type: "image", x: 0, y: 0, width: 1, height: 1, src: s, layer: "overlay"};
            },
        });
        return {renderer, rendered};
    }

    it("keeps an overlay image drawable while the renderer lives, frees it on destroy", () => {
        const {renderer} = rendererWithImageOverlay("live");
        churn("f");
        expect(imageCacheStats().retained).toBe(1);

        renderer.destroy();
        expect(imageCacheStats().retained).toBe(0);
    });

    it("frees an overlay's previous image once it re-renders", () => {
        const {renderer} = rendererWithImageOverlay("swap");
        churn("g");
        expect(imageCacheStats().retained).toBe(1);
        renderer.addSceneOverlay("img", {
            render: () => ({type: "image", x: 0, y: 0, width: 1, height: 1, src: src("swap-new"), layer: "overlay"}),
        });
        expect(imageCacheStats().retained).toBe(0);
        renderer.destroy();
        expect(imageCacheStats().retained).toBe(0);
    });
});
