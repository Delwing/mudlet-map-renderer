import {describe, expect, it} from "vitest";
import {buildDrawCommands} from "../src/draw/DrawCommandBuilder";
import type {
    CircleCommand,
    PolygonCommand,
    RectCommand,
} from "../src/draw/DrawCommand";
import {shapeToRecording} from "../src/render/shapeToRecording";
import {svgFromBatches} from "../src/render/SvgRenderer";
import type {CircleShape, PolygonShape, RectShape} from "../src/scene/Shape";

const camera = {scale: 10, offsetX: 100, offsetY: 50};

function firstCommand(shapes: Parameters<typeof buildDrawCommands>[0]) {
    return buildDrawCommands(shapes, camera).flatMap(b => b.commands)[0];
}

describe("paint.alpha on non-line shapes", () => {
    it("carries rect alpha into draw commands", () => {
        const rect: RectShape = {
            type: "rect",
            x: 0, y: 0, width: 2, height: 2,
            paint: {fill: "red", alpha: 0.15},
        };
        const cmd = firstCommand([rect]) as RectCommand;
        expect(cmd.type).toBe("rect");
        expect(cmd.alpha).toBe(0.15);
    });

    it("carries circle alpha into draw commands", () => {
        const circle: CircleShape = {
            type: "circle",
            cx: 1, cy: 1, radius: 2,
            paint: {fill: "red", alpha: 0.4},
        };
        const cmd = firstCommand([circle]) as CircleCommand;
        expect(cmd.type).toBe("circle");
        expect(cmd.alpha).toBe(0.4);
    });

    it("carries polygon alpha into draw commands", () => {
        const polygon: PolygonShape = {
            type: "polygon",
            vertices: [0, 0, 2, 0, 1, 2],
            paint: {fill: "red", alpha: 0.7},
        };
        const cmd = firstCommand([polygon]) as PolygonCommand;
        expect(cmd.type).toBe("polygon");
        expect(cmd.alpha).toBe(0.7);
    });

    it("leaves alpha undefined when the paint sets none", () => {
        const circle: CircleShape = {
            type: "circle",
            cx: 0, cy: 0, radius: 1,
            paint: {fill: "red"},
        };
        const cmd = firstCommand([circle]) as CircleCommand;
        expect(cmd.alpha).toBeUndefined();
    });

    it("emits opacity in SVG output for rect, circle and polygon", () => {
        const shapes = [
            {type: "rect", x: 0, y: 0, width: 1, height: 1, paint: {fill: "red", alpha: 0.15}},
            {type: "circle", cx: 2, cy: 0, radius: 1, paint: {fill: "red", alpha: 0.4}},
            {type: "polygon", vertices: [4, 0, 5, 0, 4.5, 1], paint: {fill: "red", alpha: 0.7}},
        ] as (RectShape | CircleShape | PolygonShape)[];
        const svg = svgFromBatches(buildDrawCommands(shapes, camera)).join("\n");
        expect(svg).toContain('opacity="0.15"');
        expect(svg).toContain('opacity="0.4"');
        expect(svg).toContain('opacity="0.7"');
    });

    it("omits opacity in SVG output when alpha is not set", () => {
        const circle: CircleShape = {
            type: "circle",
            cx: 0, cy: 0, radius: 1,
            paint: {fill: "red"},
        };
        const svg = svgFromBatches(buildDrawCommands([circle], camera)).join("\n");
        expect(svg).not.toContain("opacity");
    });

    it("carries alpha into Konva-path recordings (shapeToRecording)", () => {
        const circle: CircleShape = {
            type: "circle",
            cx: 0, cy: 0, radius: 1,
            paint: {fill: "red", alpha: 0.4},
        };
        const node = shapeToRecording({
            type: "group",
            x: 0, y: 0,
            children: [circle],
        });
        expect(node.commands).toHaveLength(1);
        expect((node.commands[0] as {alpha?: number}).alpha).toBe(0.4);
    });
});
