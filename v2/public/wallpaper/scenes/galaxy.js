// 은하: 나선팔을 따라 뿌린 별 입자(인스턴스 스프라이트) + 같은 나선식을 쓰는 성운 원반 + 먼 별밭.
// 입자 배치는 three.js 공식 예제 webgpu_tsl_galaxy(MIT)의 SpriteNodeMaterial 방식을 따른다.
import * as THREE from 'three/webgpu';
import {
    Fn, float, vec2, vec4, color, uniform, uv, screenUV, sin, cos, atan, log, exp, pow, fract,
    mix, length, normalize, smoothstep, max, abs, instancedBufferAttribute,
} from 'three/tsl';
import { vnoise, fbm } from '../noise.js';
import { makeStars } from '../stars.js';

const STAR_COUNT = 120000;
const ARMS = 2;
const WIND = 2.6;          // 나선이 감기는 정도(반지름이 e배 될 때 도는 각도)
const R0 = 0.5;
const DISC_SIZE = 14;
const FOV = 42;
const FOCAL = 0.5 / Math.tan(THREE.MathUtils.degToRad(FOV) / 2);
const SPIN = 0.006;        // 은하 전체 회전(rad/s). 차등 회전은 쓰지 않는다: 오래 켜 두면 팔이 풀린다.

function mulberry32(seed) {
    let a = seed;
    return () => {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function buildStars(uTime) {
    const rand = mulberry32(20261202);
    const gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
    const pos = new Float32Array(STAR_COUNT * 3);
    const look = new Float32Array(STAR_COUNT * 4);   // rgb + 크기

    const warm = new THREE.Color('#ffd2a1');
    const hot = new THREE.Color('#fff1dc');
    const blue = new THREE.Color('#7ea6ff');
    const pink = new THREE.Color('#ff3d7f');
    const c = new THREE.Color();

    for (let i = 0; i < STAR_COUNT; i++) {
        const pick = rand();
        let r, angle, y, size, gain;
        if (pick < 0.18) {                       // 중심 팽대부
            r = Math.abs(gauss()) * 0.45;
            angle = rand() * Math.PI * 2;
            y = gauss() * 0.20 * Math.exp(-r * 1.2);
            c.copy(warm).lerp(hot, rand() * 0.7);
            size = 0.016 + rand() * 0.016;
            gain = 0.16 + rand() * 0.20;
        } else if (pick < 0.80) {                // 나선팔
            r = R0 + 4.3 * Math.pow(rand(), 1.5);
            const arm = Math.floor(rand() * ARMS);
            angle = (arm * Math.PI * 2) / ARMS + WIND * Math.log(r / R0) + gauss() * (rand() < 0.7 ? 0.20 : 0.55);
            r += gauss() * 0.12;
            y = gauss() * 0.05;
            const t = THREE.MathUtils.smoothstep(r, 0.6, 3.2);
            c.copy(warm).lerp(blue, t);
            size = 0.014 + rand() * 0.016;
            gain = 0.16 + rand() * 0.30;
            const special = rand();
            if (special < 0.025) {               // 분홍빛 성운 매듭
                c.copy(pink); size *= 1.6; gain = 0.45;
            } else if (special < 0.04) {         // 밝은 청색 거성
                c.set('#cfe0ff'); size *= 2.2; gain = 0.9;
            }
        } else {                                 // 팔 사이를 메우는 원반 별
            r = Math.min(-Math.log(1 - rand()) * 1.7, 6.5);
            angle = rand() * Math.PI * 2;
            y = gauss() * 0.09;
            c.copy(warm).lerp(blue, rand());
            size = 0.012 + rand() * 0.012;
            gain = 0.10 + rand() * 0.16;
        }
        pos.set([Math.cos(angle) * r, y, Math.sin(angle) * r], i * 3);
        look.set([c.r * gain, c.g * gain, c.b * gain, size], i * 4);
    }

    const aPos = instancedBufferAttribute(new THREE.InstancedBufferAttribute(pos, 3));
    const aLook = instancedBufferAttribute(new THREE.InstancedBufferAttribute(look, 4));

    const material = new THREE.SpriteNodeMaterial({ depthWrite: false, blending: THREE.AdditiveBlending });
    material.positionNode = aPos;
    // 반짝임 속도는 별마다 0.5~3 rad/s. 위치를 그대로 곱하면 속도가 수십 rad/s까지 올라가 프레임 사이에서 튄다.
    const rate = fract(aPos.x.mul(13.7).add(aPos.z.mul(7.3))).mul(2.5).add(0.5);
    const twinkle = sin(uTime.mul(rate).add(aPos.z.mul(40.0))).mul(0.12).add(0.88);
    material.scaleNode = aLook.w.mul(twinkle);
    const d = length(uv().sub(0.5)).mul(2.0);
    material.colorNode = vec4(aLook.rgb, exp(d.mul(d).mul(-5.0)).mul(smoothstep(1.0, 0.6, d)));

    const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), material, STAR_COUNT);
    mesh.frustumCulled = false;
    return mesh;
}

function buildDisc() {
    const material = new THREE.MeshBasicNodeMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    material.colorNode = Fn(() => {
        const p = uv().sub(0.5).mul(DISC_SIZE).toVar();
        const r = length(p).toVar();
        const theta = atan(p.y.negate(), p.x);
        const phase = theta.sub(log(max(r, 0.05).div(R0)).mul(WIND)).mul(ARMS).toVar();
        const arm = pow(cos(phase).mul(0.5).add(0.5), 2.5);
        const cloud = fbm(p.mul(1.3), 4);
        const fine = fbm(p.mul(3.6).add(vec2(11.0, 3.0)), 3);
        const falloff = exp(r.mul(-0.75)).mul(smoothstep(6.6, 3.6, r));

        // 팔 안쪽 가장자리를 따라 흐르는 먼지 띠
        const lane = pow(cos(phase.add(0.9)).mul(0.5).add(0.5), 6.0)
            .mul(smoothstep(0.35, 0.70, fine)).mul(smoothstep(0.3, 1.0, r));
        const density = falloff.mul(arm.mul(0.85).add(0.15)).mul(cloud.mul(1.3).add(0.15))
            .mul(lane.mul(0.85).oneMinus());

        const tint = mix(color('#ffbe86'), color('#5f86ff'), smoothstep(0.3, 2.6, r));
        const knots = pow(vnoise(p.mul(5.0)), 8.0).mul(arm).mul(falloff).mul(2.0);
        const core = exp(r.mul(-3.6)).mul(0.7);
        const col = tint.mul(density).mul(0.70)
            .add(color('#ff4f93').mul(knots))
            .add(color('#ffe9cf').mul(core));
        return vec4(col, 1.0);
    })();

    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(DISC_SIZE, DISC_SIZE), material);
    mesh.rotation.x = -Math.PI / 2;
    return mesh;
}

function buildBackdrop({ uTime, uAspect, uPixel }, basis) {
    const stars = makeStars(uTime, uPixel.div(FOCAL));
    return Fn(() => {
        const s = screenUV.sub(0.5);
        const dir = normalize(
            basis.right.mul(s.x.mul(uAspect)).add(basis.up.mul(s.y.negate())).add(basis.forward.mul(FOCAL)),
        ).toVar();
        const q = dir.xy.div(abs(dir.z).add(0.5)).mul(1.8).toVar();
        const haze = pow(fbm(q.add(vec2(3.1, 7.7)), 5), 3.0);
        const hue = vnoise(q.mul(0.7).add(vec2(9.2, 1.4)));
        const col = color('#010206').toVar();
        col.addAssign(mix(color('#10206a'), color('#5a1466'), hue).mul(haze).mul(0.30));
        col.addAssign(stars(dir, float(150.0)).mul(0.6));
        col.addAssign(stars(dir, float(70.0)));
        return vec4(col, 1.0);
    })();
}

export default {
    id: 'galaxy',
    name: 'Galaxy',
    create(ctx) {
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);
        const basis = {
            right: uniform(new THREE.Vector3(1, 0, 0)),
            up: uniform(new THREE.Vector3(0, 1, 0)),
            forward: uniform(new THREE.Vector3(0, 0, -1)),
        };
        scene.backgroundNode = buildBackdrop(ctx, basis);

        const spin = new THREE.Group();
        spin.add(buildDisc(), buildStars(ctx.uTime));
        const tilt = new THREE.Group();
        tilt.rotation.set(0.10, 0, 0.24);
        tilt.add(spin);
        scene.add(tilt);

        const target = new THREE.Vector3(0, -0.2, 0);
        return {
            scene,
            camera,
            renderScale: 1,
            post: { bloom: 0.5, radius: 0.75, threshold: 0.45, vignette: 0.45 },
            update(t) {
                const p = ctx.uPointer.value;
                const orbit = Math.sin(t * 0.011) * 0.18 + p.x * 0.06;
                const lift = 0.40 + Math.sin(t * 0.007) * 0.04 - p.y * 0.03;
                const dist = 9.4;
                camera.position.set(
                    Math.sin(orbit) * Math.cos(lift) * dist,
                    Math.sin(lift) * dist,
                    Math.cos(orbit) * Math.cos(lift) * dist,
                );
                camera.lookAt(target);
                camera.updateMatrixWorld();
                const e = camera.matrixWorld.elements;
                basis.right.value.set(e[0], e[1], e[2]);
                basis.up.value.set(e[4], e[5], e[6]);
                basis.forward.value.set(-e[8], -e[9], -e[10]);
                spin.rotation.y = t * SPIN;
            },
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
