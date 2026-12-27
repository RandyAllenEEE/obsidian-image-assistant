import { describe, expect, it } from "vitest";
import { projection, rotatedSize, cropPixels, warp } from "../../../src/ui/PerspectiveGeometry";

const corners = [{ x: 20, y: 10 }, { x: 80, y: 10 }, { x: 80, y: 50 }, { x: 20, y: 50 }];
describe("crop geometry", () => {
    it("uses the full rotated bounds and maps a screen selection once", () => {
        expect(rotatedSize(400, 200, 45)).toEqual({width: 425, height: 425});
        expect(rotatedSize(400, 200, 270)).toEqual({width: 200, height: 400});
        const img = {left: -20, top: 10, width: 100, height: 200};
        expect(cropPixels(img, {left: 0, top: 20, width: 90, height: 35}, 200, 400))
            .toEqual({left: 40, top: 20, width: 160, height: 70});
        expect(cropPixels(img, {...img, top: 400}, 200, 400)).toBeNull();
    });
    it("preselects the four corners without removing the surrounding photo", () => {
        const plan = projection(corners, 100, 60, null)!;
        expect(plan).toMatchObject({width: 100, height: 60, selection: {left: 20, top: 10, width: 60, height: 40}});
        const data = new Uint8ClampedArray(100*60*4);
        for (const {x,y} of [...corners, {x:95,y:30}]) data.set([40,5,128,255], 4*(x+y*100));
        const result = new Uint8ClampedArray(data.length);
        warp({width:100,height:60,data} as ImageData, {width:100,height:60,data:result} as ImageData, plan);
        expect(result).toEqual(data);
    });
    it("maps all four trapezoid corners onto a custom rectangle", () => {
        const points = corners.map((p,i) => i === 0 ? {x:28,y:12} : p);
        const plan = projection(points, 100, 60, 1)!;
        expect(plan.selection.width).toBe(plan.selection.height);
        const [a,b,c,d,e,f,g,h] = plan.matrix;
        [[0,0],[1,0],[1,1],[0,1]].forEach(([u,v],i) => {
            expect((a*u+b*v+c)/(g*u+h*v+1)).toBeCloseTo(points[i].x);
            expect((d*u+e*v+f)/(g*u+h*v+1)).toBeCloseTo(points[i].y);
        });
    });
    it("preserves visible colors next to transparent pixels in a downsampled preview", () => {
        const plan = projection(corners, 100, 60, null)!;
        const data = new Uint8ClampedArray(100 * 60 * 4);
        data.set([10, 100, 255, 255, 255, 0, 0, 0]);
        data.set([10, 100, 255, 255, 255, 0, 0, 0], 100 * 4);
        const output = new Uint8ClampedArray(50 * 30 * 4);
        warp({ width: 100, height: 60, data } as ImageData,
            { width: 50, height: 30, data: output } as ImageData, plan);
        expect([...output.slice(0, 4)]).toEqual([10, 100, 255, 128]);
        expect([...output.slice(4, 8)]).toEqual([0, 0, 0, 0]);
    });

    it.each([0, -2, NaN, Infinity])("rejects an invalid target ratio %s", ratio => {
        expect(projection(corners, 100, 60, ratio)).toBeNull();
    });

    it("keeps a preselected crop inside the projected photo across skew and ratio changes", () => {
        for (const ratio of [null, 1, 16 / 9, 3 / 4]) {
            for (let offset = -12; offset <= 12; offset += 2) {
                const points = corners.map((point, i) => i < 2 ? { ...point, x: point.x + offset } : point);
                const plan = projection(points, 100, 60, ratio)!;
                const { left, top, width, height } = plan.selection;
                expect(left).toBeGreaterThanOrEqual(0);
                expect(top).toBeGreaterThanOrEqual(0);
                expect(left + width).toBeLessThanOrEqual(plan.width);
                expect(top + height).toBeLessThanOrEqual(plan.height);
                if (ratio !== null) expect(Math.abs(width - height * ratio)).toBeLessThanOrEqual(1);
            }
        }
    });

    it("rejects crossing, tiny, flat and unbounded projections", () => {
        expect(projection([corners[0],corners[2],corners[1],corners[3]],100,60,null)).toBeNull();
        expect(projection(corners.map(p => ({x:p.x,y:p.y/100})),100,60,null)).toBeNull();
        expect(projection([...corners.slice(0,3),{x:50,y:30}],100,60,null)).toBeNull();
        expect(projection(corners,100,60,100000)).toBeNull();
    });
});
