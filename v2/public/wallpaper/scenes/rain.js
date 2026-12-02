// 비: 김 서린 창유리에 맺힌 물방울과 흘러내리는 물줄기, 그 너머로 번진 밤거리 불빛.
// 물은 방울마다 따로 그리지 않고 하나의 두께장으로 더한 뒤 등고선으로 자른다(메타볼).
// 그래서 가까운 방울끼리는 목이 이어지며 한 덩어리가 되고, 흘러내리는 물줄기는 지나는 길의 방울을 삼킨다.
import * as THREE from 'three/webgpu';
import {
    Fn, float, vec2, vec3, vec4, color, uniform, screenUV, sin, cos, fract, floor, mod, abs, exp, mix, length,
    smoothstep, clamp, step, max, dot,
} from 'three/tsl';
import { hash12, hash33, vnoise } from '../noise.js';

const HORIZON = -0.10;      // 불빛이 몰려 있는 높이(화면 중앙이 0, 위가 +)
const REFRACT = 4.0;        // 물방울이 상을 뒤집어 비추는 세기
const SURFACE = 0.4;        // 두께장을 물 표면으로 자르는 값. 낮출수록 방울이 멀리서도 이어진다
const TAIL_LENGTH = 3.2;    // 물줄기 머리 뒤로 물이 이어지는 길이(머리 반지름의 배수). 보이는 꼬리는 이 값의 절반쯤이다
const RAIN_WRAP = 1024;     // 빗줄기 위상을 되감는 칸 수. 무늬도 같은 주기로 되풀이되어 되감는 순간이 보이지 않는다
const FLOW_WRAP = 4 * 3600; // 물줄기가 흐른 시간의 한계(초, 기본 크기 기준). 이 안에서는 float32 오차가 높이 2400픽셀 화면에서 1픽셀을 넘지 않는다
const TRAIL_BEADS = 30;    // 물줄기 뒤에 남는 잔방울의 세로 간격(화면 높이당 개수)

// 빛망울 층. scale: 화면 높이당 칸 수, sharp/blur: 물 너머로 볼 때/김 너머로 볼 때 반지름(칸 기준), drift: 가로 이동(화면 높이/초)
const LIGHTS = [
    { scale: 4.5, density: 0.60, sharp: 0.26, blur: 0.42, drift: 0.0, gain: 0.60 },
    { scale: 7.5, density: 0.55, sharp: 0.24, blur: 0.40, drift: 0.005, gain: 0.50 },
    { scale: 12.0, density: 0.50, sharp: 0.22, blur: 0.36, drift: -0.008, gain: 0.40 },
];
// 유리 너머로 떨어지는 빗줄기 층(먼 것부터). cols/rows: 화면 높이당 칸 수, length: 칸 높이 대비 빗줄기 길이,
// speed: 화면 높이/초, width: 굵기(화면 높이 기준), slant: 바람에 기운 정도, density: 칸에 빗줄기가 있을 확률
// 층별 위상을 vec3 하나에 담아 넘기므로 3층까지만 둘 수 있다.
const RAIN = [
    { cols: 90, rows: 6.0, length: 0.50, speed: 1.5, width: 0.0006, slant: 0.10, density: 0.55, gain: 0.45 },
    { cols: 52, rows: 4.0, length: 0.60, speed: 2.3, width: 0.0009, slant: 0.12, density: 0.50, gain: 0.55 },
    { cols: 26, rows: 2.5, length: 0.70, speed: 3.2, width: 0.0014, slant: 0.14, density: 0.45, gain: 0.40 },
];
// 배경 패널에서 조절하는 값(1이 기본 모습). size: 물방울 크기 배율, flow: 물줄기가 흘러내리는 속도 배율,
// amount: 물방울·물줄기·빗줄기가 생기는 확률 배율, fall: 빗줄기가 떨어지는 속도 배율, mist: 유리에 김이 서린 정도
const PARAMS = [
    { id: 'size', name: 'Drop size', min: 0.5, max: 2, step: 0.05, value: 1 },
    { id: 'flow', name: 'Flow speed', min: 0, max: 3, step: 0.05, value: 1 },
    { id: 'amount', name: 'Rain amount', min: 0, max: 2, step: 0.05, value: 1 },
    { id: 'fall', name: 'Rain speed', min: 0.2, max: 2, step: 0.05, value: 1 },
    { id: 'mist', name: 'Mist', min: 0, max: 1, step: 0.05, value: 1 },
];
const PALETTE = ['#ffb46b', '#ffd9a0', '#ff8a3c', '#5ad1e6', '#f4f0ff', '#ff7a5a', '#b48cff', '#ffc98a'];

// 흘러내리는 물줄기 층. cols: 화면 높이당 열 수, size: 머리 크기 배율
const RUNNERS = [
    { cols: 6, seed: 1.7, size: 1.0 },
    { cols: 10, seed: 5.3, size: 0.7 },
    { cols: 15, seed: 9.9, size: 0.5 },
];
// 맺힌 물방울 층. scale: 화면 높이당 칸 수, density: 칸에 방울이 있을 확률
const BEADS = [
    { scale: 18, seed: 3.1, density: 0.35 },
    { scale: 30, seed: 8.7, density: 0.50 },
    { scale: 48, seed: 14.3, density: 0.50 },
];

function buildCity(uTime, uPixel, { uRain, uAmount }) {
    // 떨어지는 빗줄기의 밝기. 칸마다 한 줄기가 머리를 아래로 두고 위로 갈수록 흐려진다.
    const rainfall = (p, clear) => {
        let sum = float(0.0);
        RAIN.forEach((L, n) => {
            const x = p.x.add(p.y.mul(L.slant)).mul(L.cols).add(n * 31.0);
            const col = floor(x);
            const v = p.y.mul(L.rows).add(uRain[['x', 'y', 'z'][n]]).add(hash12(vec2(col, n + 0.5)).mul(37.0)).add(8.0).toVar();
            const h = hash12(vec2(col, mod(floor(v), RAIN_WRAP).add(n * 57.0))).toVar();
            const fy = fract(v);
            const dx = fract(x).sub(0.5).sub(h.sub(0.5).mul(0.6)).div(L.cols);
            const w = max(mix(L.width * 1.8, L.width, clear), uPixel.mul(0.75));
            const line = exp(dx.mul(dx).div(w.mul(w)).negate());
            const along = smoothstep(0.0, 0.04, fy).mul(smoothstep(0.04, L.length, fy).oneMinus());
            sum = sum.add(line.mul(along).mul(step(uAmount.mul(L.density).oneMinus(), fract(h.mul(7.7)))).mul(L.gain));
        });
        return sum;
    };

    const pick = (h) => {
        let c = color(PALETTE[0]);
        for (let i = 1; i < PALETTE.length; i++) c = mix(c, color(PALETTE[i]), step(i / PALETTE.length, h));
        return c;
    };

    // lens: 물방울 너머로 보는 정도(빛망울이 작아진다), clear: 김이 걷힌 정도(빛이 또렷하고 밝아진다)
    return (p, lens, clear) => {
        const col = mix(color('#0a1022'), color('#03050c'), smoothstep(-0.2, 0.5, p.y)).toVar();
        const dh = p.y.sub(HORIZON).div(0.25);
        // 연무의 짙고 옅음과 색은 느린 사인파로 준다(화면 전체에 깔리는 값이라 노이즈를 쓰지 않는다)
        const haze = exp(dh.mul(dh).negate())
            .mul(sin(p.x.mul(2.7).add(uTime.mul(0.03))).mul(sin(p.x.mul(1.1).add(2.0))).mul(0.3).add(0.85));
        const tint = mix(color('#3a1c2e'), color('#10283c'), sin(p.x.mul(3.3).add(1.7)).mul(sin(p.y.mul(4.1).add(0.4))).mul(0.5).add(0.5));
        col.addAssign(tint.mul(haze).mul(mix(0.9, 1.5, clear)));

        LIGHTS.forEach((L, n) => {
            // 칸을 반 칸 밀어 잡으면 2×2 칸만 봐도 반지름 0.7칸까지의 불빛을 놓치지 않는다
            const g = vec2(p.x.add(uTime.mul(L.drift)), p.y).mul(L.scale).add(n * 17.0);
            const id = floor(g.sub(0.5)).toVar();
            const f = g.sub(id).toVar();
            const sum = vec3(0.0).toVar();
            for (let dy = 0; dy <= 1; dy++) {
                for (let dx = 0; dx <= 1; dx++) {
                    const c = id.add(vec2(dx, dy));
                    const h = hash33(vec3(c, n * 7.1 + 1.0)).toVar();
                    const d = length(f.sub(vec2(dx, dy)).sub(h.xy.mul(0.6).add(0.2)));
                    const radius = mix(L.blur, L.sharp, lens).mul(h.y.mul(0.5).add(0.75));
                    const disc = smoothstep(radius.mul(0.7), radius, d).oneMinus();
                    // 불빛은 지평선 띠에 몰려 있고, 그 위로는 드문드문 건물 불빛이 있다
                    const wy = c.y.add(0.5 - n * 17.0).div(L.scale);
                    const dy2 = wy.sub(HORIZON).div(0.2);
                    const band = max(
                        exp(dy2.mul(dy2).negate()),
                        smoothstep(0.1, 0.45, wy).oneMinus().mul(step(HORIZON, wy)).mul(0.18),
                    );
                    const flicker = sin(uTime.mul(h.x.mul(0.7).add(0.3)).add(h.y.mul(40.0))).mul(0.15).add(0.85);
                    sum.addAssign(pick(fract(h.z.mul(7.3))).mul(disc).mul(step(1 - L.density, h.z)).mul(band).mul(flicker));
                }
            }
            col.addAssign(sum.mul(L.gain).mul(mix(0.5, 1.8, clear)));
        });
        // 빗줄기는 뒤쪽 불빛을 받아 빛난다. 김 너머로는 조금 흐리게 보인다.
        const rain = rainfall(p, clear).mul(mix(0.7, 1.0, clear));
        col.addAssign(color('#a8c0ff').mul(0.22).add(col.mul(0.9)).mul(rain));
        return col;
    };
}

function buildGlass({ uTime, uPointer, uAspect, uPixel }, u) {
    const { uFlow, uSize, uAmount, uMist } = u;
    const city = buildCity(uTime, uPixel, u);

    // 두께장에 방울 하나를 더한다. d: 방울 중심에서 본 위치, R: 장이 닿는 반지름(보이는 반지름은 약 0.6배)
    const addDrop = (acc, d, R, amp) => {
        const q = d.div(max(R, 1e-4)).toVar();
        const lobe = max(dot(q, q).oneMinus(), 0.0);
        const f = lobe.mul(lobe).mul(amp).toVar();
        acc.field.addAssign(f);
        acc.off.addAssign(d.mul(f));
        acc.nrm.addAssign(q.mul(f));
    };

    // 물줄기가 구불구불 내려가는 길(열 너비 기준). 화면 높이 y의 함수라서 지나간 자국이 제자리에 남는다.
    const path = (y, a, b) => sin(y.mul(6.0).add(a.mul(30.0))).mul(0.09)
        .add(sin(y.mul(15.0).add(b.mul(50.0))).mul(0.04))
        .add(sin(y.mul(41.0).add(a.mul(90.0))).mul(0.02));

    const runners = (acc, p, { cols, seed, size }) => {
        const gx = p.x.mul(cols).add(seed);
        const col = floor(gx);
        const fx = fract(gx).sub(0.5);
        const hc = hash33(vec3(col, seed, 1.0)).toVar();
        const speed = hc.x.mul(0.14).add(0.08);          // 화면 높이/초
        const gap = hc.y.mul(0.9).add(1.1);              // 같은 열의 물줄기 사이 간격
        const v = p.y.add(uFlow.mul(speed)).div(gap).add(hc.y.mul(13.0)).toVar();
        const hr = hash12(vec2(col.add(floor(v).mul(1.37)), seed + 3.3)).toVar();
        // 있고 없고는 크기(hr)와 따로 뽑는다. 그래야 양을 줄여도 큰 물줄기만 남지 않는다.
        const alive = step(uAmount.mul(0.6).oneMinus(), fract(hr.mul(7.3)));

        // 머리는 멈칫거리며 내려간다. 진폭은 위로 거슬러 오르지 않는 한계로 잡는다.
        const omega = hr.mul(0.8).add(0.8);
        const headV = sin(uFlow.mul(omega).add(hr.mul(40.0))).mul(speed.mul(0.9).div(gap.mul(omega))).add(0.3);
        const s = fract(v).sub(headV).mul(gap).toVar();  // 머리에서 위로 잰 거리
        const R = hr.mul(0.016).add(0.020).mul(size).toVar();
        addDrop(acc, vec2(fx.sub(path(p.y.sub(s), hc.x, hc.z)).div(cols), s), R, alive);

        // 꼬리: 머리 윗부분에서 넓게 시작해 짧게 좁아지는 물. 머리와 한 덩어리로 이어져 눈물방울 모양이 된다.
        const dx = fx.sub(path(p.y, hc.x, hc.z)).div(cols).toVar();
        const behind = step(0.0, s).mul(alive).toVar();
        const tail = clamp(s.div(R.mul(TAIL_LENGTH)), 0.0, 1.0).oneMinus();
        const qx = dx.div(max(R.mul(0.95).mul(tail), 1e-4)).toVar();
        const lobe = max(qx.mul(qx).oneMinus(), 0.0);
        const ft = lobe.mul(lobe).mul(tail).mul(smoothstep(0.0, R.mul(0.8), s)).mul(alive).mul(0.9).toVar();
        acc.field.addAssign(ft);
        acc.off.addAssign(vec2(dx, 0.0).mul(ft));
        acc.nrm.addAssign(vec2(qx, 0.0).mul(ft));

        // 지나간 자리: 김이 걷힌 줄이 남고, 그 길에 있던 방울은 쓸려 나갔다가 다시 맺힌다.
        // 자국은 다음 물줄기의 칸이 시작되기 전에 다 사라져야 이음매가 생기지 않는다(머리는 칸의 0.525 높이까지 올라온다).
        const fade = clamp(s.div(gap.mul(0.45)), 0.0, 1.0).oneMinus().mul(alive).toVar();
        const fresh = fade.mul(behind).toVar();
        const adx = abs(dx);
        acc.streak.assign(max(acc.streak, smoothstep(R.mul(0.08), R.mul(0.5), adx).oneMinus().mul(fresh)));
        // 쓸어 가는 경계는 머리 몸통 안에서 완만하게 시작해, 머리 옆의 방울이 직선으로 잘리지 않게 한다
        const swept = smoothstep(R.mul(-0.5), R.mul(0.5), s).mul(fade);
        acc.wipe.assign(max(acc.wipe, smoothstep(R.mul(0.5), R, adx).oneMinus().mul(swept)));

        // 물줄기가 흘리고 간 잔방울. 가까운 것끼리, 그리고 꼬리와 이어 붙는다.
        const by = p.y.mul(TRAIL_BEADS);
        const hb = hash12(vec2(floor(by), col.add(seed)));
        const Rb = R.mul(0.45).mul(hb.mul(0.6).add(0.4)).mul(fresh);
        addDrop(
            acc,
            vec2(dx.add(hb.sub(0.5).mul(R).mul(0.5)), fract(by).sub(0.5).div(TRAIL_BEADS)),
            Rb,
            step(0.3, hb).mul(behind),
        );
    };

    const beads = (acc, p, { scale, seed, density }) => {
        const g = p.mul(scale).add(seed);
        const id = floor(g.sub(0.5)).toVar();
        const f = g.sub(id).toVar();
        const kept = acc.wipe.oneMinus().toVar();
        for (let dy = 0; dy <= 1; dy++) {
            for (let dx = 0; dx <= 1; dx++) {
                const h = hash33(vec3(id.add(vec2(dx, dy)), seed)).toVar();
                // 빗방울이 유리에 떨어져 출렁이며 맺히고, 천천히 불어나다가 마른다
                const rate = h.x.mul(0.02).add(0.012);
                const life = fract(h.z.add(uTime.mul(rate))).toVar();
                const age = life.div(rate).toVar();      // 맺힌 뒤 지난 시간(초)
                const land = smoothstep(0.0, 0.12, age).mul(exp(age.mul(-5.0)).mul(cos(age.mul(22.0))).mul(0.3).add(1.0));
                const grow = land.mul(life.mul(0.4).add(0.6)).mul(smoothstep(0.9, 1.0, life).oneMinus());
                const R = h.y.mul(h.y).mul(0.45).add(0.25).mul(grow);
                const d = f.sub(vec2(dx, dy)).sub(h.xy.mul(0.6).add(0.2));
                addDrop(acc, d.div(scale), R.div(scale), step(uAmount.mul(density).oneMinus(), fract(h.z.mul(5.7))).mul(kept));
            }
        }
    };

    return Fn(() => {
        const s = screenUV.sub(0.5);
        const p = vec2(s.x.mul(uAspect), s.y.negate()).toVar();
        const acc = {
            field: float(0.0).toVar(),   // 물의 두께장. SURFACE를 넘는 곳이 물이다
            off: vec2(0.0).toVar(),      // 방울 중심에서 본 위치의 가중합(굴절에 쓴다)
            nrm: vec2(0.0).toVar(),      // 방울 안에서의 위치(-1~1)의 가중합(하이라이트에 쓴다)
            streak: float(0.0).toVar(),  // 물줄기가 지나가 김이 걷힌 자국
            wipe: float(0.0).toVar(),    // 물줄기가 맺힌 방울을 쓸어 간 정도
        };
        // 물은 크기 배율만큼 늘인 좌표에서 그린다. 방울과 방울 사이 간격이 함께 커진다.
        const pg = p.div(uSize).toVar();
        RUNNERS.forEach((layer) => runners(acc, pg, layer));
        BEADS.forEach((layer) => beads(acc, pg, layer));

        const wet = smoothstep(SURFACE, SURFACE + 0.12, acc.field).toVar();
        const inv = float(1.0).div(max(acc.field, 1e-3)).toVar();
        const nrm = acc.nrm.mul(inv).toVar();

        // 물이 닿은 곳은 김이 걷혀 또렷하고, 물방울은 볼록렌즈처럼 풍경을 뒤집어 비춘다.
        // 김이 옅을수록 물이 닿지 않은 곳도 그만큼 걷힌 것으로 본다.
        const clear = clamp(wet.add(acc.streak.mul(0.6)), 0.0, 1.0).oneMinus().mul(uMist).oneMinus().toVar();
        const view = p.sub(acc.off.mul(inv).mul(wet).mul(uSize).mul(REFRACT)).add(uPointer.mul(vec2(-0.02, 0.02)));
        const col = city(view, wet, clear).toVar();

        // 김 서린 유리: 풍경이 뿌옇게 뜨고, 잔 물기가 고르지 않게 맺혀 있다
        const mist = vnoise(p.mul(200.0));
        const fogged = col.mul(0.8).add(color('#0a1220').mul(0.6)).mul(mist.mul(0.10).add(0.95));
        col.assign(mix(fogged, col, clear));

        // 표면을 따라 도는 어두운 테두리가 이어 붙은 방울을 한 덩어리로 보이게 한다
        const rim = smoothstep(SURFACE + 0.06, SURFACE + 0.36, acc.field).oneMinus().mul(wet).toVar();
        col.mulAssign(rim.mul(0.45).oneMinus());
        // 물은 주변 빛을 모은다: 안쪽은 은은하게 뜨고, 아래쪽 가장자리에는 지나온 빛이 초승달처럼 맺힌다
        col.addAssign(color('#16233c').mul(wet).mul(0.5));
        col.addAssign(color('#a9c2e6').mul(rim).mul(smoothstep(0.05, 0.45, nrm.y.negate())).mul(0.38));
        const toLight = nrm.sub(vec2(-0.22, 0.26));
        col.addAssign(color('#dcebff').mul(exp(dot(toLight, toLight).mul(-90.0))).mul(wet).mul(0.7));
        return vec4(col, 1.0);
    })();
}

export default {
    id: 'rain',
    name: 'Rain',
    params: PARAMS,
    create(ctx, params) {
        const scene = new THREE.Scene();
        const value = { ...params };
        // 속도 배율을 바꿔도 화면이 튀지 않도록, 흐른 양은 여기서 프레임마다 쌓아 셰이더에 넘긴다.
        const u = {
            uFlow: uniform(0),                      // 물줄기가 흐른 시간(초, 속도 배율이 반영된 값)
            uRain: uniform(new THREE.Vector3()),    // 빗줄기 층별 위상(칸 단위, RAIN_WRAP에서 되감는다)
            uSize: uniform(value.size),
            uAmount: uniform(value.amount),
            uMist: uniform(value.mist),
        };
        let flow = 0;
        let last = 0;
        const phase = RAIN.map(() => 0);
        scene.backgroundNode = buildGlass(ctx, u);
        return {
            scene,
            update(t, dt) {
                // 엔진이 시각을 되감으면 흐른 시간도 함께 되감아 float32 정밀도를 지킨다.
                if (t < last) flow = 0;
                last = t;
                // 물은 크기 배율만큼 늘인 좌표에서 흐르므로, 크기로 나눠야 화면에서의 속도가 크기와 무관해진다.
                flow += dt * value.flow / value.size;
                u.uFlow.value = flow;
                RAIN.forEach((L, n) => { phase[n] = (phase[n] + dt * L.speed * L.rows * value.fall) % RAIN_WRAP; });
                u.uRain.value.fromArray(phase);
                // 흐른 시간이 한계를 넘으면 엔진에 시각을 되감아 달라고 알린다(오차는 화면에서 크기 배율만큼 커진다).
                return flow * value.size > FLOW_WRAP;
            },
            setParam(id, v) {
                value[id] = v;
                u.uSize.value = value.size;
                u.uAmount.value = value.amount;
                u.uMist.value = value.mist;
            },
            camera: new THREE.PerspectiveCamera(50, 1, 0.1, 10),
            renderScale: 1,
            post: { bloom: 0.5, radius: 0.8, threshold: 0.5, vignette: 0.5 },
        };
    },
};
