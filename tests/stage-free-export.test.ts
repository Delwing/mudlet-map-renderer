import {describe, expect, it} from "vitest";
import Konva from "konva";
import {MapState} from "../src/MapState";
import {MapRenderer} from "../src/rendering/MapRenderer";
import {SvgExporter} from "../src/export/SvgExporter";
import {CanvasExporter, PngBytesExporter} from "../src/export/CanvasExporter";
import {createSettings} from "../src/types/Settings";
import {Parchment} from "../src/style";
import {createTestMapReader} from "./helpers";

function firstRoomId(state: MapState): number {
    const room = state.currentAreaInstance!.getPlane(state.currentZIndex!)!.getRooms()[0];
    return room.id;
}

describe("stage-free export (StaticExportContext)", () => {
    it("SvgExporter renders from a bare MapState", () => {
        const state = new MapState(createTestMapReader(), createSettings());
        state.setArea(1, 0);
        const svg = new SvgExporter().render({state});
        expect(svg).toContain("<svg");
        expect(svg).toContain("</svg>");
    });

    it("returns undefined when no area is set", () => {
        const state = new MapState(createTestMapReader(), createSettings());
        expect(new SvgExporter().render({state})).toBeUndefined();
    });

    it("matches renderer.export output for the same state", () => {
        const renderer = new MapRenderer(createTestMapReader(), createSettings());
        renderer.drawArea(1, 0);
        const roomId = firstRoomId(renderer.state);
        renderer.setPosition(roomId);
        const viaRenderer = renderer.export(new SvgExporter({roomId, padding: 4}));
        renderer.destroy();

        const state = new MapState(createTestMapReader(), createSettings());
        state.setPosition(roomId);
        const stageFree = new SvgExporter({roomId, padding: 4}).render({state});

        expect(stageFree).toBe(viaRenderer);
    });

    it("honours an explicit style", () => {
        const state = new MapState(createTestMapReader(), createSettings());
        state.setArea(1, 0);
        const plain = new SvgExporter().render({state});
        const styled = new SvgExporter().render({state, style: Parchment});
        expect(styled).not.toBe(plain);
    });

    it("does not create a Konva stage", () => {
        const before = Konva.stages.length;
        const state = new MapState(createTestMapReader(), createSettings());
        state.setArea(1, 0);
        new SvgExporter().render({state});
        new CanvasExporter({width: 64, height: 64}).render({state});
        expect(Konva.stages.length).toBe(before);
    });

    it("PngBytesExporter renders from a bare MapState", () => {
        const state = new MapState(createTestMapReader(), createSettings());
        state.setArea(1, 0);
        const png = new PngBytesExporter({width: 64, height: 64}).render({state});
        expect(png).toBeInstanceOf(Uint8Array);
        // PNG signature
        expect(Array.from(png!.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
    });
});
