import {
    CanvasTexture,
    ClampToEdgeWrapping,
    MeshPhysicalMaterial,
    NoColorSpace,
    RepeatWrapping,
    SRGBColorSpace,
} from "three";
import type { MeshPhysicalMaterialParameters } from "three";

const SIZE = 256;
const TAU = Math.PI * 2;

type Rgb = { r: number; g: number; b: number };
type Sample = { r: number; g: number; b: number; height: number; roughness: number };
type Sampler = (u: number, v: number, out: Sample) => void;
type TextureSet = {
    map: CanvasTexture;
    bumpMap: CanvasTexture;
    roughnessMap: CanvasTexture;
};
type WrappingMode = typeof RepeatWrapping | typeof ClampToEdgeWrapping;

export type PatisserieMaterials = {
    gingerbread: MeshPhysicalMaterial;
    icing: MeshPhysicalMaterial;
    peppermint: MeshPhysicalMaterial;
    wafer: MeshPhysicalMaterial;
    chocolate: MeshPhysicalMaterial;
    snow: MeshPhysicalMaterial;
    wood: MeshPhysicalMaterial;
    brass: MeshPhysicalMaterial;
    candyGlass: Record<"honey" | "amber" | "ruby" | "emerald", MeshPhysicalMaterial>;
    gumdrops: MeshPhysicalMaterial[];
    dispose(): void;
};

function rgb(hex: number): Rgb {
    return {
        r: (hex >> 16) & 255,
        g: (hex >> 8) & 255,
        b: hex & 255,
    };
}

function scaledRgb(color: Rgb, scale: number): Rgb {
    return { r: color.r * scale, g: color.g * scale, b: color.b * scale };
}

function clamp01(value: number): number {
    return Math.min(1, Math.max(0, value));
}

function fract(value: number): number {
    return value - Math.floor(value);
}

function smoothstep(edge0: number, edge1: number, value: number): number {
    const t = clamp01((value - edge0) / (edge1 - edge0));
    return t * t * (3 - 2 * t);
}

function writeMix(out: Sample, a: Rgb, b: Rgb, amount: number): void {
    const t = clamp01(amount);
    out.r = a.r + (b.r - a.r) * t;
    out.g = a.g + (b.g - a.g) * t;
    out.b = a.b + (b.b - a.b) * t;
}

function mixOutToward(out: Sample, target: Rgb, amount: number): void {
    const t = clamp01(amount);
    out.r += (target.r - out.r) * t;
    out.g += (target.g - out.g) * t;
    out.b += (target.b - out.b) * t;
}

function multiplyOut(out: Sample, scale: number): void {
    out.r *= scale;
    out.g *= scale;
    out.b *= scale;
}

function positiveMod(value: number, modulus: number): number {
    return ((value % modulus) + modulus) % modulus;
}

function hashCell(ix: number, iy: number, seed: number): number {
    let h = Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iy, 0x165667b1) ^ Math.imul(seed, 0x9e3779b9);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
}

function periodicHash(ix: number, iy: number, cellsX: number, cellsY: number, seed: number): number {
    return hashCell(positiveMod(ix, cellsX), positiveMod(iy, cellsY), seed);
}

function valueNoise(u: number, v: number, cellsX: number, cellsY: number, seed: number): number {
    const x = u * cellsX;
    const y = v * cellsY;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);

    const a = periodicHash(ix, iy, cellsX, cellsY, seed);
    const b = periodicHash(ix + 1, iy, cellsX, cellsY, seed);
    const c = periodicHash(ix, iy + 1, cellsX, cellsY, seed);
    const d = periodicHash(ix + 1, iy + 1, cellsX, cellsY, seed);
    const ab = a + (b - a) * sx;
    const cd = c + (d - c) * sx;
    return ab + (cd - ab) * sy;
}

function fbm(
    u: number,
    v: number,
    cellsX: number,
    cellsY: number,
    seed: number,
    octaves: number,
): number {
    let sum = 0;
    let amplitude = 0.5;
    let total = 0;
    for (let octave = 0; octave < octaves; octave += 1) {
        const scale = 1 << octave;
        sum += valueNoise(u, v, cellsX * scale, cellsY * scale, seed + octave * 37) * amplitude;
        total += amplitude;
        amplitude *= 0.5;
    }
    return sum / total;
}

function dotField(
    u: number,
    v: number,
    cells: number,
    seed: number,
    density: number,
    minRadius: number,
    maxRadius: number,
): number {
    const gx = u * cells;
    const gy = v * cells;
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    let value = 0;

    for (let oy = -1; oy <= 1; oy += 1) {
        for (let ox = -1; ox <= 1; ox += 1) {
            const cellX = ix + ox;
            const cellY = iy + oy;
            const h0 = hashCell(positiveMod(cellX, cells), positiveMod(cellY, cells), seed);
            if (h0 > density) continue;

            const h1 = hashCell(positiveMod(cellX, cells), positiveMod(cellY, cells), seed + 11);
            const h2 = hashCell(positiveMod(cellX, cells), positiveMod(cellY, cells), seed + 23);
            const h3 = hashCell(positiveMod(cellX, cells), positiveMod(cellY, cells), seed + 41);
            const centerU = (cellX + 0.24 + h1 * 0.52) / cells;
            const centerV = (cellY + 0.24 + h2 * 0.52) / cells;
            let du = Math.abs(u - centerU);
            let dv = Math.abs(v - centerV);
            du = Math.min(du, 1 - du) * cells;
            dv = Math.min(dv, 1 - dv) * cells;
            const radius = minRadius + (maxRadius - minRadius) * h3;
            const distance = Math.sqrt(du * du + dv * dv);
            if (distance < radius) {
                const falloff = 1 - distance / radius;
                value += falloff * falloff * (0.65 + h0 * 0.35);
            }
        }
    }

    return clamp01(value);
}

function edgeAmount(u: number, v: number): number {
    return 1 - smoothstep(0.018, 0.115, Math.min(u, v, 1 - u, 1 - v));
}

function createCanvas(name: string): [HTMLCanvasElement, CanvasRenderingContext2D] {
    if (typeof document === "undefined") {
        throw new Error(`Cannot create ${name}: document is unavailable`);
    }
    const canvas = document.createElement("canvas");
    canvas.width = SIZE;
    canvas.height = SIZE;
    const context = canvas.getContext("2d");
    if (!context) {
        throw new Error(`Cannot create ${name}: 2D canvas context is unavailable`);
    }
    return [canvas, context];
}

function canvasTexture(
    name: string,
    canvas: HTMLCanvasElement,
    colorSpace: typeof SRGBColorSpace | typeof NoColorSpace,
    wrapping: WrappingMode,
): CanvasTexture {
    const texture = new CanvasTexture(canvas);
    texture.name = name;
    texture.colorSpace = colorSpace;
    texture.wrapS = wrapping;
    texture.wrapT = wrapping;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    return texture;
}

function createTextureSet(name: string, sampler: Sampler, wrapping: WrappingMode = RepeatWrapping): TextureSet {
    const [albedoCanvas, albedoContext] = createCanvas(`${name} albedo`);
    const [bumpCanvas, bumpContext] = createCanvas(`${name} bump`);
    const [roughnessCanvas, roughnessContext] = createCanvas(`${name} roughness`);
    const albedo = albedoContext.createImageData(SIZE, SIZE);
    const bump = bumpContext.createImageData(SIZE, SIZE);
    const roughness = roughnessContext.createImageData(SIZE, SIZE);
    const sample: Sample = { r: 0, g: 0, b: 0, height: 0, roughness: 0 };

    for (let y = 0; y < SIZE; y += 1) {
        const v = (y + 0.5) / SIZE;
        for (let x = 0; x < SIZE; x += 1) {
            const u = (x + 0.5) / SIZE;
            sampler(u, v, sample);
            const index = (y * SIZE + x) * 4;
            albedo.data[index] = Math.round(clamp01(sample.r / 255) * 255);
            albedo.data[index + 1] = Math.round(clamp01(sample.g / 255) * 255);
            albedo.data[index + 2] = Math.round(clamp01(sample.b / 255) * 255);
            albedo.data[index + 3] = 255;

            const height = Math.round(clamp01(sample.height) * 255);
            bump.data[index] = height;
            bump.data[index + 1] = height;
            bump.data[index + 2] = height;
            bump.data[index + 3] = 255;

            const rough = Math.round(clamp01(sample.roughness) * 255);
            roughness.data[index] = rough;
            roughness.data[index + 1] = rough;
            roughness.data[index + 2] = rough;
            roughness.data[index + 3] = 255;
        }
    }

    albedoContext.putImageData(albedo, 0, 0);
    bumpContext.putImageData(bump, 0, 0);
    roughnessContext.putImageData(roughness, 0, 0);

    return {
        map: canvasTexture(`${name}-albedo`, albedoCanvas, SRGBColorSpace, wrapping),
        bumpMap: canvasTexture(`${name}-bump`, bumpCanvas, NoColorSpace, wrapping),
        roughnessMap: canvasTexture(`${name}-roughness`, roughnessCanvas, NoColorSpace, wrapping),
    };
}

const gingerbreadLight = rgb(0xa65e2e);
const gingerbreadDark = rgb(0x8b451c);
const toasted = rgb(0x5a280d);
const icingBase = rgb(0xfff8ee);
const icingPit = rgb(0xe7dac5);
const snowBase = rgb(0xf2f6ff);
const snowBlue = rgb(0xdce9fb);
const snowCrystalShadow = rgb(0xc6dcf8);
const white = rgb(0xffffff);
const peppermintWhite = rgb(0xfffdf7);
const peppermintRed = rgb(0xd92638);
const waferLight = rgb(0xefc87b);
const waferDark = rgb(0xb97735);
const waferToast = rgb(0x80501f);
const chocolateBase = rgb(0x3b1f14);
const chocolateDeep = rgb(0x211008);
const chocolateBloom = rgb(0x5a3422);
const walnutDeep = rgb(0x2b160d);
const walnutMid = rgb(0x5b3018);
const walnutGold = rgb(0x8b552c);
const brassBase = rgb(0xd4a24c);
const brassDeep = rgb(0x8b6428);
const brassLight = rgb(0xf0c76a);
const gumdropSugar = rgb(0xc8c8c8);

function gingerbreadSampler(u: number, v: number, out: Sample): void {
    const crumb = fbm(u, v, 7, 7, 101, 4);
    const fine = fbm(u, v, 38, 38, 102, 2);
    const pores = dotField(u, v, 18, 103, 0.68, 0.07, 0.26);
    const edge = edgeAmount(u, v);

    writeMix(out, gingerbreadLight, gingerbreadDark, crumb * 0.78 + fine * 0.22);
    mixOutToward(out, toasted, edge * 0.66 + pores * 0.68);
    multiplyOut(out, 0.94 + fine * 0.09);
    out.height = clamp01(0.58 + (crumb - 0.5) * 0.14 + (fine - 0.5) * 0.09 - pores * 0.48 - edge * 0.08);
    out.roughness = clamp01(0.88 + pores * 0.1 + (fine - 0.5) * 0.08);
}

function icingSampler(u: number, v: number, out: Sample): void {
    const cream = fbm(u, v, 5, 5, 111, 3);
    const micro = fbm(u, v, 52, 52, 112, 2);
    const pits = dotField(u, v, 38, 113, 0.36, 0.035, 0.11);

    writeMix(out, icingPit, icingBase, 0.72 + cream * 0.24 + micro * 0.04);
    mixOutToward(out, icingPit, pits * 0.5);
    out.height = clamp01(0.62 + (cream - 0.5) * 0.08 + (micro - 0.5) * 0.025 - pits * 0.42);
    out.roughness = clamp01(0.84 + micro * 0.1 + pits * 0.12);
}

function peppermintSampler(u: number, v: number, out: Sample): void {
    const phase = fract((u + v) * 9);
    const feather = 0.006;
    const stripe = smoothstep(0, feather, 0.25 - Math.abs(phase - 0.25));
    const grain = fbm(u, v, 44, 44, 121, 2);
    const boundaryDistance = Math.min(Math.abs(phase), Math.abs(phase - 0.5), Math.abs(1 - phase));
    const boundary = 1 - smoothstep(0.006, 0.024, boundaryDistance);

    writeMix(out, peppermintWhite, peppermintRed, stripe);
    multiplyOut(out, 0.985 + grain * 0.025);
    out.height = clamp01(0.52 + stripe * 0.025 + boundary * 0.025 + (grain - 0.5) * 0.018);
    out.roughness = clamp01(0.88 + (grain - 0.5) * 0.08 + stripe * 0.025);
}

function waferSampler(u: number, v: number, out: Sample): void {
    const cells = 8;
    const localU = fract(u * cells);
    const localV = fract(v * cells);
    const edgeDistance = Math.min(localU, 1 - localU, localV, 1 - localV);
    const groove = 1 - smoothstep(0.045, 0.16, edgeDistance);
    const dents = dotField(u, v, cells, 131, 0.52, 0.11, 0.27);
    const toast = fbm(u, v, 6, 6, 132, 3);
    const grain = fbm(u, v, 46, 46, 133, 2);

    writeMix(out, waferLight, waferDark, 0.24 + toast * 0.46 + groove * 0.24);
    mixOutToward(out, waferToast, groove * 0.52 + dents * 0.34);
    multiplyOut(out, 0.95 + grain * 0.08);
    out.height = clamp01(0.63 - groove * 0.35 - dents * 0.17 + (grain - 0.5) * 0.07);
    out.roughness = clamp01(0.84 + groove * 0.13 + dents * 0.08 + (grain - 0.5) * 0.06);
}

function snowSampler(u: number, v: number, out: Sample): void {
    const drift = fbm(u, v, 5, 5, 141, 4);
    const powder = fbm(u, v, 42, 42, 142, 2);
    const sparkle = dotField(u, v, 22, 143, 0.46, 0.04, 0.1);
    const sparkleHalo = dotField(u, v, 22, 143, 0.46, 0.1, 0.21);
    const sparkleCore = Math.pow(sparkle, 0.55);
    const halo = clamp01(sparkleHalo * (1 - sparkleCore) * 1.6);

    writeMix(out, snowBlue, snowBase, 0.58 + drift * 0.34 + powder * 0.08);
    mixOutToward(out, snowCrystalShadow, halo * 0.58);
    mixOutToward(out, white, sparkleCore * 0.95);
    out.height = clamp01(0.46 + drift * 0.27 + (powder - 0.5) * 0.08 + sparkleCore * 0.22 + halo * 0.03);
    out.roughness = clamp01(0.82 + drift * 0.14 - sparkleCore * 0.22 + (powder - 0.5) * 0.05);
}

function candySampler(baseHex: number, seed: number): Sampler {
    const base = rgb(baseHex);
    const deep = scaledRgb(base, 0.68);
    const light = scaledRgb(base, 1.12);
    return (u, v, out) => {
        const cloud = fbm(u, v, 5, 5, seed, 3);
        const fine = fbm(u, v, 42, 42, seed + 1, 2);
        const smallSpeckles = dotField(u, v, 36, seed + 2, 0.22, 0.045, 0.12);
        const largeSpeckles = dotField(u, v, 15, seed + 3, 0.2, 0.06, 0.15);
        const speckles = clamp01(smallSpeckles + largeSpeckles * 0.7);
        const speckleMask = Math.pow(speckles, 0.55);

        writeMix(out, deep, light, 0.3 + cloud * 0.52 + fine * 0.12);
        mixOutToward(out, base, 0.48);
        mixOutToward(out, white, speckleMask * 0.52);
        out.height = clamp01(0.5 + (cloud - 0.5) * 0.035 + speckleMask * 0.3);
        out.roughness = clamp01(0.87 + cloud * 0.08 + speckles * 0.08);
    };
}

function chocolateSampler(u: number, v: number, out: Sample): void {
    const flow = fbm(u, v, 5, 5, 151, 4);
    const fine = fbm(u, v, 40, 40, 152, 2);
    const contour = flow * 5.5;
    const contourDistance = Math.abs(contour - Math.round(contour));
    const carved = 1 - smoothstep(0.018, 0.055, contourDistance);

    writeMix(out, chocolateDeep, chocolateBase, 0.38 + flow * 0.46);
    mixOutToward(out, chocolateBloom, (1 - carved) * 0.1 + fine * 0.07);
    mixOutToward(out, chocolateDeep, carved * 0.58);
    out.height = clamp01(0.56 + (flow - 0.5) * 0.08 + (fine - 0.5) * 0.035 - carved * 0.3);
    out.roughness = clamp01(0.82 + carved * 0.13 + (fine - 0.5) * 0.06);
}

function woodSampler(u: number, v: number, out: Sample): void {
    const warp = fbm(u, v, 3, 9, 161, 4);
    const fiber = fbm(u, v, 4, 48, 162, 3);
    const band = 0.5 + 0.5 * Math.sin((v * 10.5 + warp * 2.6 + u * 0.35) * TAU);
    const grainLine = Math.pow(band, 7);

    writeMix(out, walnutDeep, walnutMid, 0.3 + warp * 0.45 + fiber * 0.16);
    mixOutToward(out, walnutGold, (1 - grainLine) * 0.17 * warp);
    mixOutToward(out, walnutDeep, grainLine * 0.48);
    out.height = clamp01(0.52 + (fiber - 0.5) * 0.11 + (warp - 0.5) * 0.06 - grainLine * 0.12);
    out.roughness = clamp01(0.82 + grainLine * 0.11 + (fiber - 0.5) * 0.08);
}

function brassSampler(u: number, v: number, out: Sample): void {
    const brush = fbm(u, v, 3, 92, 171, 2);
    const patina = fbm(u, v, 6, 6, 172, 3);
    const fine = fbm(u, v, 8, 128, 173, 1);

    writeMix(out, brassDeep, brassLight, 0.28 + brush * 0.5 + patina * 0.18);
    mixOutToward(out, brassBase, 0.42);
    multiplyOut(out, 0.94 + fine * 0.1);
    out.height = clamp01(0.5 + (brush - 0.5) * 0.1 + (fine - 0.5) * 0.055);
    out.roughness = clamp01(0.8 + brush * 0.19 + patina * 0.06);
}

function gumdropSampler(u: number, v: number, out: Sample): void {
    const grain = fbm(u, v, 38, 38, 181, 2);
    const crystals = dotField(u, v, 18, 182, 0.72, 0.1, 0.22);
    const crystalMask = Math.pow(crystals, 0.5);
    const soft = fbm(u, v, 6, 6, 183, 3);

    writeMix(out, gumdropSugar, white, 0.42 + grain * 0.16 + crystalMask * 0.5);
    multiplyOut(out, 0.96 + soft * 0.06);
    out.height = clamp01(0.44 + soft * 0.12 + grain * 0.08 + crystals * 0.3 + crystalMask * 0.12);
    out.roughness = clamp01(0.84 + grain * 0.1 - crystalMask * 0.08);
}

export function createPatisserieMaterials(): PatisserieMaterials {
    const ownedMaterials = new Set<MeshPhysicalMaterial>();
    const ownedTextures = new Set<CanvasTexture>();

    const textureSet = (name: string, sampler: Sampler, wrapping?: WrappingMode): TextureSet => {
        const textures = createTextureSet(name, sampler, wrapping);
        ownedTextures.add(textures.map);
        ownedTextures.add(textures.bumpMap);
        ownedTextures.add(textures.roughnessMap);
        return textures;
    };

    const material = (parameters: MeshPhysicalMaterialParameters): MeshPhysicalMaterial => {
        const created = new MeshPhysicalMaterial(parameters);
        ownedMaterials.add(created);
        return created;
    };

    const gingerbreadMaps = textureSet("gingerbread", gingerbreadSampler, ClampToEdgeWrapping);
    const gingerbread = material({
        map: gingerbreadMaps.map,
        bumpMap: gingerbreadMaps.bumpMap,
        bumpScale: 0.1,
        roughnessMap: gingerbreadMaps.roughnessMap,
        roughness: 0.88,
    });

    const icingMaps = textureSet("icing", icingSampler);
    const icing = material({
        map: icingMaps.map,
        bumpMap: icingMaps.bumpMap,
        bumpScale: 0.018,
        roughnessMap: icingMaps.roughnessMap,
        roughness: 0.14,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        // Applies once main.ts binds the room environment explicitly; about five times the
        // scene's conservative snow level, enough for crisp gloss without making icing glow.
        envMapIntensity: 0.3,
    });

    const peppermintMaps = textureSet("peppermint", peppermintSampler);
    const peppermint = material({
        map: peppermintMaps.map,
        bumpMap: peppermintMaps.bumpMap,
        bumpScale: 0.014,
        roughnessMap: peppermintMaps.roughnessMap,
        roughness: 0.22,
        clearcoat: 0.42,
        clearcoatRoughness: 0.08,
    });

    const waferMaps = textureSet("wafer", waferSampler);
    const wafer = material({
        map: waferMaps.map,
        bumpMap: waferMaps.bumpMap,
        bumpScale: 0.055,
        roughnessMap: waferMaps.roughnessMap,
        roughness: 0.68,
    });

    const snowMaps = textureSet("snow", snowSampler);
    const snow = material({
        map: snowMaps.map,
        bumpMap: snowMaps.bumpMap,
        bumpScale: 0.04,
        roughnessMap: snowMaps.roughnessMap,
        roughness: 0.75,
        clearcoat: 0.16,
        clearcoatRoughness: 0.32,
    });

    const chocolateMaps = textureSet("chocolate", chocolateSampler);
    const chocolate = material({
        map: chocolateMaps.map,
        bumpMap: chocolateMaps.bumpMap,
        bumpScale: 0.028,
        roughnessMap: chocolateMaps.roughnessMap,
        roughness: 0.34,
        clearcoat: 0.24,
        clearcoatRoughness: 0.2,
    });

    const woodMaps = textureSet("wood", woodSampler);
    const wood = material({
        map: woodMaps.map,
        bumpMap: woodMaps.bumpMap,
        bumpScale: 0.024,
        roughnessMap: woodMaps.roughnessMap,
        roughness: 0.32,
        clearcoat: 0.52,
        clearcoatRoughness: 0.18,
    });

    const brassMaps = textureSet("brass", brassSampler);
    const brass = material({
        map: brassMaps.map,
        bumpMap: brassMaps.bumpMap,
        bumpScale: 0.012,
        roughnessMap: brassMaps.roughnessMap,
        roughness: 0.28,
        metalness: 0.82,
        anisotropy: 0.55,
    });

    // The emissive key stays white so the tinted map colours the glow once; per-tint
    // intensities lift every pane's luminance above the bloom threshold (0.92).
    const makeCandy = (name: string, hex: number, seed: number, emissiveIntensity: number): MeshPhysicalMaterial => {
        const maps = textureSet(`candy-${name}`, candySampler(hex, seed));
        return material({
            map: maps.map,
            bumpMap: maps.bumpMap,
            bumpScale: 0.014,
            roughnessMap: maps.roughnessMap,
            roughness: 0.15,
            emissive: 0xffffff,
            emissiveMap: maps.map,
            emissiveIntensity,
            transmission: 0.25,
            transparent: true,
            opacity: 0.88,
            ior: 1.46,
            thickness: 0.42,
            attenuationColor: hex,
            attenuationDistance: 0.85,
        });
    };

    const candyGlass = {
        honey: makeCandy("honey", 0xffb84d, 201, 2.8),
        amber: makeCandy("amber", 0xff942e, 211, 3.2),
        ruby: makeCandy("ruby", 0xe84855, 221, 5.2),
        emerald: makeCandy("emerald", 0x48c98a, 231, 3.0),
    };

    const gumdropMaps = textureSet("gumdrop-sugar", gumdropSampler);
    const gumdropColors = [0xd93654, 0xff7a2f, 0xffc93a, 0x62b846, 0x4f82d9, 0x9a55c8];
    const gumdrops = gumdropColors.map((hex) =>
        material({
            color: hex,
            map: gumdropMaps.map,
            bumpMap: gumdropMaps.bumpMap,
            bumpScale: 0.08,
            roughnessMap: gumdropMaps.roughnessMap,
            roughness: 0.48,
            clearcoat: 0.18,
            clearcoatRoughness: 0.38,
        }),
    );

    let disposed = false;
    return {
        gingerbread,
        icing,
        peppermint,
        wafer,
        chocolate,
        snow,
        wood,
        brass,
        candyGlass,
        gumdrops,
        dispose() {
            if (disposed) return;
            disposed = true;
            for (const item of ownedMaterials) item.dispose();
            for (const texture of ownedTextures) texture.dispose();
            ownedMaterials.clear();
            ownedTextures.clear();
        },
    };
}
