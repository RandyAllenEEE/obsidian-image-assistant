export interface Point { x: number; y: number }
export interface Rect { left: number; top: number; width: number; height: number }

export function rotatedSize(w: number, h: number, degrees: number) {
    const rad = degrees * Math.PI / 180;
    const c = Math.abs(Math.cos(rad)), s = Math.abs(Math.sin(rad));
    return { width: Math.ceil(w * c + h * s - 1e-8), height: Math.ceil(w * s + h * c - 1e-8) };
}

/** Both DOM rectangles are already in the rotated viewport. */
export function cropPixels(image: Rect, crop: Rect, width: number, height: number): Rect | null {
    if (!(image.width > 0 && image.height > 0)) return null;
    const x = (v: number) => Math.min(width, Math.max(0, Math.round((v - image.left) * width / image.width)));
    const y = (v: number) => Math.min(height, Math.max(0, Math.round((v - image.top) * height / image.height)));
    const left = x(crop.left), top = y(crop.top);
    const w = x(crop.left + crop.width) - left, h = y(crop.top + crop.height) - top;
    return w > 0 && h > 0 ? { left, top, width: w, height: h } : null;
}

export interface Projection {
    width: number;
    height: number;
    selection: Rect;
    matrix: number[];
}

/** Unit rectangle -> clockwise image corners. Project the whole photo back
 * through the inverse to preserve the area outside the initial selection. */
export function projection(points: Point[], width: number, height: number, ratio: number | null): Projection | null {
    if (points.length !== 4 || points.some(p => !(p.x >= 0 && p.y >= 0 && p.x <= width && p.y <= height))) return null;
    const lengths = points.map((p, i) => Math.hypot(p.x - points[(i+1)%4].x, p.y - points[(i+1)%4].y));
    for (let i = 0; i < 4; i++) {
        const p = points[i], q = points[(i+1)%4], r = points[(i+2)%4];
        const cross = (q.x-p.x)*(r.y-q.y) - (q.y-p.y)*(r.x-q.x);
        if (lengths[i] < 5 || cross < Math.max(16, 0.025 * lengths[i] * lengths[(i+1)%4])) return null;
    }
    const [p, q, r, s] = points;
    const dx = p.x-q.x+r.x-s.x, dy = p.y-q.y+r.y-s.y;
    const det = (q.x-r.x)*(s.y-r.y) - (s.x-r.x)*(q.y-r.y);
    const g = (dx*(s.y-r.y) - dy*(s.x-r.x))/det;
    const h = (dy*(q.x-r.x) - dx*(q.y-r.y))/det;
    const a = q.x*(1+g)-p.x, b = s.x*(1+h)-p.x, c = p.x;
    const d = q.y*(1+g)-p.y, e = s.y*(1+h)-p.y, f = p.y;
    let w = Math.max(lengths[0], lengths[2]), k = Math.max(lengths[1], lengths[3]);
    if (ratio !== null) {
        if (!(ratio > 0 && Number.isFinite(ratio))) return null;
        w = Math.max(w, k*ratio);
        k = w/ratio;
    }
    w = Math.round(w);
    k = Math.round(k);
    let left = 0, top = 0, right = w, bottom = k;
    for (const x of [0, width]) for (const y of [0, height]) {
        const m = a-x*g, n = b-x*h, o = d-y*g, l = e-y*h;
        const z = m*l - n*o;
        if (z <= 1e-6) return null; // horizon crosses the photo
        const u = w*((x-c)*l - (y-f)*n)/z, v = k*((y-f)*m - (x-c)*o)/z;
        left = Math.min(left, Math.floor(u + 1e-7));
        top = Math.min(top, Math.floor(v + 1e-7));
        right = Math.max(right, Math.ceil(u - 1e-7));
        bottom = Math.max(bottom, Math.ceil(v - 1e-7));
    }
    const W = right-left, H = bottom-top;
    if (!(W <= 16384 && H <= 16384 && W * H <= 32_000_000)) return null;
    return { width: W, height: H, selection: { left: -left, top: -top, width: w, height: k },
        matrix: [a,b,c,d,e,f,g,h] };
}

/** Inverse mapping at pixel centers. Interpolate premultiplied colors so
 * transparency at rotated edges cannot introduce dark halos. */
export function warp(source: ImageData, output: ImageData, plan: Projection) {
    const {width, height, data} = source;
    const {selection: rect, matrix: [a,b,c,d,e,f,g,h]} = plan;
    const dest = output.data;
    const sx = plan.width/output.width, sy = plan.height/output.height;
    for (let row = 0, i = 0; row < output.height; row++) {
        const v = ((row + 0.5)*sy - rect.top)/rect.height;
        for (let col = 0; col < output.width; col++, i+=4) {
            const u = ((col + 0.5)*sx - rect.left)/rect.width;
            const z = g*u + h*v + 1;
            const x = (a*u+b*v+c)/z, y = (d*u+e*v+f)/z;
            if (!(z > 0 && x >= 0 && y >= 0 && x < width && y < height)) continue;
            const px = Math.max(0, x-0.5), py = Math.max(0, y-0.5);
            const x0 = Math.floor(px), y0 = Math.floor(py);
            const fx = px-x0, fy = py-y0;
            const tl = 4*(y0*width+x0), tr = tl + (x0+1 < width ? 4 : 0);
            const step = y0+1 < height ? width*4 : 0;
            const bl = tl+step, br = tr+step;
            const A = (1-fx)*(1-fy)*data[tl+3], B = fx*(1-fy)*data[tr+3];
            const C = (1-fx)*fy*data[bl+3], D = fx*fy*data[br+3];
            const alpha = A+B+C+D;
            dest[i+3] = alpha;
            if (alpha > 0) for (let j = 0; j < 3; j++) {
                dest[i+j] = (A*data[tl+j]+B*data[tr+j]+C*data[bl+j]+D*data[br+j])/alpha;
            }
        }
    }
}
