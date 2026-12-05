/**
 * Walk a {@link GroupShape} into a {@link RecordingGroupNode} — the unit the
 * Konva layer infrastructure consumes for replay. Same shape → command map
 * the legacy DrawingBackend → CanvasBackend pair did, but in one step with
 * no backend interface.
 *
 * Returns the node without attaching it to a layer; the caller decides which
 * layer to push it into (overlay layer materializes one Konva.Group per
 * recording, scene/grid/topLabel batch many recordings into one shared
 * sceneFunc).
 */

import {RecordingGroupNode} from "./RecordingLayer";
import {transformFill, resolveDash, type GroupShape, type Shape} from "../scene/Shape";
import {acquireImage, onImageLoad, type ImageLease} from "./imageCache";

/**
 * @param lease Holds every image element the recording draws, so the shared
 *   image cache doesn't release a bitmap this recording can still paint.
 *   Release it once the recording is discarded. Without one, image elements
 *   are cached but never force-released (see {@link ImageLease}).
 */
export function shapeToRecording(group: GroupShape, lease?: ImageLease): RecordingGroupNode {
    const node = new RecordingGroupNode(group.x, group.y);
    if (group.noScale) node.noScaling = true;
    node.layer = group.layer;
    addChildren(node, group.children, 0, 0, lease);
    return node;
}

function addChildren(
    node: RecordingGroupNode,
    children: Shape[],
    ox: number,
    oy: number,
    lease: ImageLease | undefined,
): void {
    for (const child of children) {
        addShape(node, child, ox, oy, lease);
    }
}

function addShape(
    node: RecordingGroupNode,
    shape: Shape,
    ox: number,
    oy: number,
    lease: ImageLease | undefined,
): void {
    switch (shape.type) {
        case "rect":
            node.commands.push({
                type: "rect",
                x: shape.x + ox,
                y: shape.y + oy,
                w: shape.width,
                h: shape.height,
                fill: transformFill(shape.paint.fill, ox, oy, 1, 0, 0),
                stroke: shape.paint.stroke,
                sw: shape.paint.strokeWidth ?? 0,
                cr: shape.cornerRadius ?? 0,
                dash: resolveDash(shape.paint.dash, shape.paint.dashEnabled),
                alpha: shape.paint.alpha,
            });
            return;
        case "circle":
            node.commands.push({
                type: "circle",
                cx: shape.cx + ox,
                cy: shape.cy + oy,
                r: shape.radius,
                fill: transformFill(shape.paint.fill, ox, oy, 1, 0, 0),
                stroke: shape.paint.stroke,
                sw: shape.paint.strokeWidth ?? 0,
                dash: resolveDash(shape.paint.dash, shape.paint.dashEnabled),
                alpha: shape.paint.alpha,
            });
            return;
        case "line": {
            const points = (ox === 0 && oy === 0)
                ? shape.points
                : translatePoints(shape.points, ox, oy);
            node.commands.push({
                type: "line",
                points,
                stroke: shape.paint.stroke,
                sw: shape.paint.strokeWidth ?? 0,
                dash: resolveDash(shape.paint.dash, shape.paint.dashEnabled),
                lineCap: shape.lineCap,
                lineJoin: shape.lineJoin,
                alpha: shape.paint.alpha,
            });
            return;
        }
        case "polygon":
            node.commands.push({
                type: "polygon",
                vertices: (ox === 0 && oy === 0)
                    ? shape.vertices
                    : translatePoints(shape.vertices, ox, oy),
                fill: transformFill(shape.paint.fill, ox, oy, 1, 0, 0),
                stroke: shape.paint.stroke,
                sw: shape.paint.strokeWidth ?? 0,
                alpha: shape.paint.alpha,
            });
            return;
        case "text":
            node.commands.push({
                type: "text",
                x: shape.x + ox,
                y: shape.y + oy,
                text: shape.text,
                fontSize: shape.fontSize,
                fontFamily: shape.fontFamily ?? "sans-serif",
                fontStyle: shape.fontStyle ?? "normal",
                fill: shape.fill ?? "black",
                stroke: shape.stroke,
                sw: shape.strokeWidth ?? 0,
                align: shape.align ?? "left",
                vAlign: shape.verticalAlign ?? "top",
                w: shape.width ?? 0,
                h: shape.height ?? 0,
                baselineRatio: shape.baselineRatio,
                transform: shape.transform,
            });
            return;
        case "image": {
            const image = acquireImage(shape.src, lease);
            node.commands.push({
                type: "image",
                x: shape.x + ox,
                y: shape.y + oy,
                w: shape.width,
                h: shape.height,
                image,
                transform: shape.transform,
            });
            return;
        }
        case "group":
            addChildren(node, shape.children, ox + shape.x, oy + shape.y, lease);
            return;
    }
}

function translatePoints(points: number[], ox: number, oy: number): number[] {
    const out = new Array<number>(points.length);
    for (let i = 0; i < points.length; i += 2) {
        out[i] = points[i] + ox;
        out[i + 1] = points[i + 1] + oy;
    }
    return out;
}

export {onImageLoad};
