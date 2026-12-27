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
    it("rejects crossing, tiny, flat and unbounded projections", () => {
        expect(projection([corners[0],corners[2],corners[1],corners[3]],100,60,null)).toBeNull();
        expect(projection(corners.map(p => ({x:p.x,y:p.y/100})),100,60,null)).toBeNull();
        expect(projection([...corners.slice(0,3),{x:50,y:30}],100,60,null)).toBeNull();
        expect(projection(corners,100,60,100000)).toBeNull();
    });
});
