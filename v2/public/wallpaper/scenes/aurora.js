// 오로라: 밤하늘 + 별 + 오로라 커튼 + 겹겹의 산 능선 + 호수 반사.
// 전체가 한 장의 프래그먼트 셰이더(TSL)라서 WebGPU/WebGL2에서 똑같이 돈다.
import * as THREE from 'three/webgpu';
import {
    Fn, Loop, If, float, vec2, vec3, vec4, color, screenUV, screenCoordinate,
    sin, cos, atan, fract, floor, abs, pow, exp, mix, length, normalize,
    smoothstep, clamp, step, max,
} from 'three/tsl';
import { hash12, vnoise, ridge } from '../noise.js';
import { makeStars } from '../stars.js';

const FOCAL = 0.9;           // 화면 높이 1 기준 초점거리(세로 화각 약 58도)
const AURORA_STEPS = 32;

const ZENITH = color('#01030a');
const HORIZON = color('#0a2b3c');
const GREEN = vec3(0.08, 1.0, 0.40);
const VIOLET = vec3(0.46, 0.13, 0.72);
const HAZE = color('#12464a');

// 오로라 커튼: 하늘 높이 1인 평면 위에 놓인 구불구불한 띠. z가 클수록 멀다.
const CURTAINS = [
    { z: 2.2, amp: 0.50, k: 1.40, phase: 0.0, speed: 0.024, width: 0.07, gain: 1.0 },
    { z: 3.9, amp: 0.85, k: 0.85, phase: 2.1, speed: -0.018, width: 0.10, gain: 0.9 },
    { z: 6.8, amp: 1.20, k: 0.55, phase: 4.4, speed: 0.013, width: 0.16, gain: 0.75 },
];

const MOUNTAINS = [
    { freq: 2.1, seed: 3.7, base: 0.050, amp: 0.250, tint: color('#061522'), mist: 0.30, trees: 0 },
    { freq: 3.4, seed: 11.2, base: 0.026, amp: 0.150, tint: color('#030b13'), mist: 0.16, trees: 0 },
    { freq: 5.6, seed: 23.9, base: 0.010, amp: 0.075, tint: color('#010306'), mist: 0.05, trees: 0.022 },
];

function buildSky({ uTime, uPointer, uAspect, uPixel }) {
    const stars = makeStars(uTime, uPixel.div(FOCAL));

    const aurora = Fn(([dir, jitter]) => {
        const acc = vec3(0.0).toVar();
        const inv = float(1.0).div(max(dir.y, 0.03)).toVar();
        Loop(AURORA_STEPS, ({ i }) => {
            const fi = float(i).add(jitter).div(AURORA_STEPS).toVar();   // 0(커튼 아래) → 1(위)
            const q = dir.xz.mul(fi.mul(1.3).add(1.0)).mul(inv).toVar();   // 이 높이에서 시선이 지나는 지점(x, z)
            const sum = float(0.0).toVar();
            CURTAINS.forEach((c, n) => {
                const wobble = sin(q.x.mul(0.83).add(uTime.mul(0.031)).add(n * 2.1)).mul(0.26)
                    .add(sin(q.x.mul(0.31).sub(uTime.mul(0.017)).add(n * 4.7)).mul(0.19));
                const a = q.x.mul(c.k).add(c.phase).add(uTime.mul(c.speed)).toVar();
                const zc = sin(a).add(sin(a.mul(2.3).add(1.7)).mul(0.3)).mul(c.amp).add(c.z).add(wobble);
                const d = q.y.sub(zc).div(c.width).toVar();
                // 시트에서 먼 지점(기여 0.2% 미만)은 노이즈 계산을 건너뛴다. 대부분의 스텝이 여기에 해당한다.
                If(abs(d).lessThan(2.5), () => {
                    const sheet = exp(d.mul(d).negate());
                    const rays = vnoise(vec2(q.x.mul(6.0).add(uTime.mul(0.05)), uTime.mul(0.08).add(n * 3.1)))
                        .mul(vnoise(vec2(q.x.mul(19.0).sub(uTime.mul(0.07)), uTime.mul(0.11).add(n * 5.3))).mul(0.6).add(0.4));
                    const patch = smoothstep(0.25, 0.70, vnoise(vec2(q.x.mul(0.35).sub(uTime.mul(0.025)), n * 11.7)));
                    sum.addAssign(sheet.mul(rays.mul(rays).mul(2.2).add(0.10)).mul(patch).mul(c.gain));
                });
            });
            const envelope = smoothstep(0.0, 0.10, fi).mul(exp(fi.mul(-2.6))).mul(smoothstep(1.0, 0.55, fi));
            const tint = mix(GREEN, VIOLET, smoothstep(0.08, 0.65, fi));
            acc.addAssign(tint.mul(sum.mul(envelope)));
        });
        return acc.mul(17.0 / AURORA_STEPS).mul(smoothstep(0.03, 0.15, dir.y));
    });

    const ridgeLine = (az, freq, seed) => {
        const x = az.mul(freq).add(seed);
        return ridge(vnoise(vec2(x, seed))).mul(0.60)
            .add(vnoise(vec2(x.mul(2.3), seed + 5)).mul(0.25))
            .add(vnoise(vec2(x.mul(5.1), seed + 9)).mul(0.10))
            .add(vnoise(vec2(x.mul(11.0), seed + 13)).mul(0.05));
    };

    // 가까운 능선 위의 침엽수림: 칸마다 높이가 다른 삼각형을 두 겹으로 겹친다.
    const treeline = (az) => {
        const row = (freq, seed) => {
            const c = az.mul(freq).add(seed);
            const h = hash12(vec2(floor(c), seed));
            return max(abs(fract(c).sub(0.5)).mul(-2.6).add(1.0), 0.0).mul(h.mul(0.7).add(0.3));
        };
        return max(row(95.0, 1.3), row(61.0, 7.9).mul(0.8));
    };

    return Fn(() => {
        const uv = screenUV.sub(0.5);
        const p = vec2(uv.x.mul(uAspect), uv.y.negate());

        // 카메라: 살짝 위를 보고, 포인터와 시간에 따라 아주 조금 움직인다.
        const pitch = float(0.30).sub(uPointer.y.mul(0.015));
        const yaw = uPointer.x.mul(0.04).add(sin(uTime.mul(0.02)).mul(0.03));
        const r0 = normalize(vec3(p, FOCAL)).toVar();
        const cp = cos(pitch), sp = sin(pitch);
        const r1 = vec3(r0.x, r0.y.mul(cp).add(r0.z.mul(sp)), r0.z.mul(cp).sub(r0.y.mul(sp))).toVar();
        const cy = cos(yaw), sy = sin(yaw);
        const rd = vec3(r1.x.mul(cy).add(r1.z.mul(sy)), r1.y, r1.z.mul(cy).sub(r1.x.mul(sy))).toVar();

        // 수면 아래쪽은 물결로 흔든 방향으로 하늘을 한 번 더 본다(반사).
        const water = step(rd.y, 0.0).toVar();
        const wp = rd.xz.div(abs(rd.y).add(0.02)).toVar();
        const ripple = vnoise(wp.mul(vec2(4.0, 18.0)).add(vec2(uTime.mul(0.20), uTime.mul(0.55)))).sub(0.5)
            .add(vnoise(wp.mul(vec2(9.0, 41.0)).add(vec2(uTime.mul(-0.25), uTime.mul(0.90)))).sub(0.5).mul(0.5))
            .mul(clamp(abs(rd.y).mul(6.0), 0.0, 1.0))
            .mul(water).toVar();
        const dir = normalize(vec3(
            rd.x.add(ripple.mul(0.012)),
            max(mix(rd.y, abs(rd.y).add(ripple.mul(0.035)), water), 0.0005),
            rd.z,
        )).toVar();

        const el = dir.y.div(length(dir.xz)).toVar();
        const az = atan(dir.x, dir.z).toVar();

        const col = mix(HORIZON, ZENITH, pow(clamp(dir.y, 0.0, 1.0), 0.38)).toVar();
        col.addAssign(stars(dir, float(150.0)).mul(0.6));
        col.addAssign(stars(dir, float(70.0)));
        col.addAssign(aurora(dir, hash12(screenCoordinate)));

        const aa = uPixel.mul(1.5);
        for (const m of MOUNTAINS) {
            let top = ridgeLine(az, m.freq, m.seed).mul(m.amp).add(m.base);
            if (m.trees) top = top.add(treeline(az).mul(m.trees));
            const mask = smoothstep(top.add(aa), top.sub(aa), el);
            const shade = mix(m.tint, HAZE.mul(0.5), exp(el.mul(-45.0)).mul(m.mist));
            col.assign(mix(col, shade, mask));
        }

        const fresnel = pow(abs(rd.y).oneMinus(), 4.0);
        const reflected = col.mul(mix(0.55, 0.95, fresnel)).add(vec3(0.002, 0.006, 0.010));
        col.assign(mix(col, reflected, water));
        col.addAssign(HAZE.mul(exp(abs(rd.y).mul(-32.0)).mul(0.10)));

        return vec4(col, 1.0);
    })();
}

export default {
    id: 'aurora',
    name: 'Aurora',
    create(ctx) {
        const scene = new THREE.Scene();
        scene.backgroundNode = buildSky(ctx);
        return {
            scene,
            camera: new THREE.PerspectiveCamera(50, 1, 0.1, 10),
            renderScale: 0.8,
            post: { bloom: 0.55, radius: 0.7, threshold: 0.55 },
        };
    },
};
