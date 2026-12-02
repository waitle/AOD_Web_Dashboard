// 실크: 사인파를 겹겹이 휘어 만든 매끈한 높이장에 조명을 얹어 새틴 천의 주름처럼 보이게 한다.
// 격자 노이즈를 쓰지 않아 하이라이트에 격자 자국이 생기지 않는다. 앞쪽에는 느리게 떠다니는 빛 먼지.
import * as THREE from 'three/webgpu';
import {
    Fn, vec2, vec3, vec4, color, uv, screenUV, sin, cos, fract, pow, mix, length, normalize,
    smoothstep, max, dot, exp, dFdx, dFdy, instancedBufferAttribute,
} from 'three/tsl';

const WARP_STEPS = 5;
const FOLDS = 28;         // 주름 촘촘함
const MOTE_COUNT = 220;
const PALETTE = [
    [0.00, '#05061a'],
    [0.30, '#1a1a66'],
    [0.55, '#5a2aa6'],
    [0.78, '#c4467e'],
    [1.00, '#f3a962'],
];

function palette(t) {
    let col = color(PALETTE[0][1]);
    for (let i = 1; i < PALETTE.length; i++) {
        col = mix(col, color(PALETTE[i][1]), smoothstep(PALETTE[i - 1][0], PALETTE[i][0], t));
    }
    return col;
}

function buildCloth({ uTime, uPointer, uAspect, uPixel }) {
    return Fn(() => {
        const s = screenUV.sub(0.5);
        const p = vec2(s.x.mul(uAspect), s.y.negate()).add(uPointer.mul(vec2(0.03, -0.03)));
        const t = uTime.mul(0.045);

        const q = p.mul(1.35).toVar();
        for (let i = 1; i <= WARP_STEPS; i++) {
            const k = 0.55 / i;
            q.assign(vec2(q.x.add(sin(q.y.mul(i * 1.1).add(t.mul(0.9 + 0.13 * i)).add(i * 1.7)).mul(k)), q.y));
            q.assign(vec2(q.x, q.y.add(cos(q.x.mul(i * 0.9).sub(t.mul(0.7 + 0.11 * i)).add(i * 2.3)).mul(k))));
        }
        const h = sin(q.x.mul(1.3).add(q.y.mul(0.9))).mul(0.5)
            .add(sin(q.y.mul(2.1).sub(q.x.mul(0.6)).add(1.3)).mul(0.25))
            .add(sin(q.x.add(q.y).mul(3.4).add(t)).mul(0.08))
            .mul(0.6).add(0.5).toVar();

        // h의 등고선을 따라 주름을 세우고, 화면 미분으로 기울기를 얻어 법선을 만든다.
        const fold = sin(h.mul(FOLDS)).toVar();
        const slope = vec2(dFdx(fold), dFdy(fold)).div(uPixel);
        const n = normalize(vec3(slope.mul(-0.055), 1.0)).toVar();
        const light = normalize(vec3(0.45, -0.55, 0.70));
        const diffuse = max(dot(n, light), 0.0);
        const gloss = pow(max(dot(n, normalize(light.add(vec3(0.0, 0.0, 1.0)))), 0.0), 60.0);
        const sheen = pow(n.z.oneMinus(), 2.0);

        const base = palette(h.mul(0.85).add(p.x.mul(0.10)).add(0.06));
        const col = base.mul(diffuse.mul(1.05).add(0.10)).mul(fold.mul(0.22).add(0.78))
            .add(mix(base.mul(3.0), color('#ffe6d2'), 0.35).mul(gloss).mul(0.5))
            .add(color('#8f78ff').mul(sheen).mul(0.14));
        return vec4(col.mul(0.80), 1.0);
    })();
}

function buildMotes(uTime) {
    const seed = new Float32Array(MOTE_COUNT * 4);
    let a = 97;
    const rand = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
    for (let i = 0; i < seed.length; i++) seed[i] = rand();
    const aSeed = instancedBufferAttribute(new THREE.InstancedBufferAttribute(seed, 4));

    const material = new THREE.SpriteNodeMaterial({ depthWrite: false, blending: THREE.AdditiveBlending });
    const speed = aSeed.w.mul(0.6).add(0.4);
    material.positionNode = vec3(
        aSeed.x.sub(0.5).mul(16.0).add(sin(uTime.mul(0.07).mul(speed).add(aSeed.y.mul(40.0))).mul(0.5)),
        fract(aSeed.y.add(uTime.mul(0.006).mul(speed))).sub(0.5).mul(9.0),
        aSeed.z.sub(0.5).mul(7.0),
    );
    material.scaleNode = aSeed.w.mul(aSeed.w).mul(0.10).add(0.025);
    const d = length(uv().sub(0.5)).mul(2.0);
    const glow = exp(d.mul(d).mul(-5.0)).mul(smoothstep(1.0, 0.6, d));
    const pulse = sin(uTime.mul(0.3).mul(speed).add(aSeed.x.mul(50.0))).mul(0.35).add(0.65);
    material.colorNode = vec4(mix(color('#ffd3b0'), color('#c9b8ff'), aSeed.z), glow.mul(pulse).mul(0.55));

    const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), material, MOTE_COUNT);
    mesh.frustumCulled = false;
    return mesh;
}

export default {
    id: 'silk',
    name: 'Silk',
    create(ctx) {
        const scene = new THREE.Scene();
        scene.backgroundNode = buildCloth(ctx);
        scene.add(buildMotes(ctx.uTime));
        const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 50);
        camera.position.z = 7;
        return {
            scene,
            camera,
            renderScale: 1,
            post: { bloom: 0.35, radius: 0.8, threshold: 0.6, vignette: 0.5 },
            resize(w, h) {
                camera.aspect = w / h;
                camera.updateProjectionMatrix();
            },
            dispose() {
                scene.traverse((o) => {
                    o.geometry?.dispose();
                    o.material?.dispose();
                });
            },
        };
    },
};
