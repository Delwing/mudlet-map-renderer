import {describe, expect, it, vi} from "vitest";
import {createCanvas} from "canvas";
import {MapState} from "../src/MapState";
import {
    AsyncCanvasExporter,
    AsyncPngBytesExporter,
    CanvasExporter,
    PngBytesExporter,
} from "../src/export/CanvasExporter";
import {renderToCanvas} from "../src/render/CanvasRenderer";
import type {SceneOverlay} from "../src/overlay/SceneOverlay";
import {createSettings} from "../src/types/Settings";
import {createTestMapReader} from "./helpers";

const SIZE = 64;

/** A solid-red PNG data URL, like a Mudlet label pixmap. */
function redPng(): string {
    const canvas = createCanvas(4, 4);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ff0000";
    ctx.fillRect(0, 0, 4, 4);
    return canvas.toDataURL("image/png");
}

/** Overlay that covers the whole export viewport with one image. */
function fullImageOverlay(src: string): SceneOverlay {
    return {
        render: (_state, b) => ({
            type: "image",
            x: b.minX,
            y: b.minY,
            width: b.maxX - b.minX,
            height: b.maxY - b.minY,
            src,
            layer: "overlay",
        }),
    };
}

function areaState(): MapState {
    const state = new MapState(createTestMapReader(), createSettings());
    state.setArea(1, 0);
    return state;
}

function centrePixel(canvas: any): number[] {
    return Array.from(canvas.getContext("2d").getImageData(SIZE / 2, SIZE / 2, 1, 1).data);
}

describe("canvas export — image shapes", () => {
    it("draws label images in Node (synchronous render)", () => {
        const canvas = new CanvasExporter({width: SIZE, height: SIZE}).render({
            state: areaState(),
            sceneOverlays: [fullImageOverlay(redPng())],
        });
        expect(centrePixel(canvas)).toEqual([255, 0, 0, 255]);
    });

    it("renderAsync draws them too", async () => {
        const canvas = await new AsyncCanvasExporter({width: SIZE, height: SIZE}).render({
            state: areaState(),
            sceneOverlays: [fullImageOverlay(redPng())],
        });
        expect(centrePixel(canvas)).toEqual([255, 0, 0, 255]);
    });

    it("sync and async PNG bytes agree", async () => {
        const context = {state: areaState(), sceneOverlays: [fullImageOverlay(redPng())]};
        const sync = new PngBytesExporter({width: SIZE, height: SIZE}).render(context);
        const async = await new AsyncPngBytesExporter({width: SIZE, height: SIZE}).render(context);
        expect(async).toEqual(sync);
    });

    it("skips a broken image instead of throwing", () => {
        expect(() => new CanvasExporter({width: SIZE, height: SIZE}).render({
            state: areaState(),
            sceneOverlays: [fullImageOverlay("data:image/png;base64,bm90IGEgcG5n")],
        })).not.toThrow();
    });
});

describe("renderToCanvas — undecoded images", () => {
    const batch = [{
        layer: "overlay" as const,
        commands: [{type: "image" as const, x: 0, y: 0, w: 1, h: 1, src: "x"}],
    }];

    function drawsWith(image: object): boolean {
        const ctx = {drawImage: vi.fn()} as unknown as CanvasRenderingContext2D;
        renderToCanvas(ctx, batch as any, {imageFactory: () => image});
        return (ctx.drawImage as any).mock.calls.length > 0;
    }

    it("skips an image that is still loading", () => {
        expect(drawsWith({complete: false, naturalWidth: 0})).toBe(false);
    });

    it("skips a broken image", () => {
        expect(drawsWith({complete: true, naturalWidth: 0})).toBe(false);
    });

    it("draws a decoded image and sources without a complete flag", () => {
        expect(drawsWith({complete: true, naturalWidth: 4})).toBe(true);
        expect(drawsWith({width: 4, height: 4})).toBe(true);
    });
});
