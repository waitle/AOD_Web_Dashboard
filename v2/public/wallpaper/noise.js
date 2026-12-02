// 공용 TSL 노이즈. WebGPU(WGSL)와 WebGL2(GLSL) 양쪽에서 같은 결과가 나오도록
// sin 기반 해시 대신 fract 기반 해시를 쓴다. (Dave Hoskins, "Hash without Sine", MIT)
import { Fn, float, vec2, vec3, fract, floor, dot, mix, abs } from 'three/tsl';

export const hash12 = Fn(([p]) => {
    const p3 = fract(vec3(p.x, p.y, p.x).mul(0.1031)).toVar();
    p3.addAssign(dot(p3, p3.yzx.add(33.33)));
    return fract(p3.x.add(p3.y).mul(p3.z));
});

export const hash33 = Fn(([p]) => {
    const p3 = fract(p.mul(vec3(0.1031, 0.1030, 0.0973))).toVar();
    p3.addAssign(dot(p3, p3.yxz.add(33.33)));
    return fract(p3.xxy.add(p3.yxx).mul(p3.zyx));
});

// 2D value noise, 0..1
export const vnoise = Fn(([p]) => {
    const i = floor(p).toVar();
    const f = fract(p).toVar();
    const u = f.mul(f).mul(f.mul(-2.0).add(3.0)).toVar();
    const a = hash12(i);
    const b = hash12(i.add(vec2(1.0, 0.0)));
    const c = hash12(i.add(vec2(0.0, 1.0)));
    const d = hash12(i.add(vec2(1.0, 1.0)));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
});

const rot = (q) => vec2(q.x.mul(0.8).sub(q.y.mul(0.6)), q.x.mul(0.6).add(q.y.mul(0.8)));

// 옥타브 수는 셰이더 생성 시점에 고정(JS 루프로 펼침). 결과는 대략 0..1.
export const fbm = (p, octaves = 4, lacunarity = 2.02, gain = 0.5) => {
    let q = p;
    let amp = 0.5;
    let norm = 0;
    let sum = float(0.0);
    for (let i = 0; i < octaves; i++) {
        sum = sum.add(vnoise(q).mul(amp));
        norm += amp;
        q = rot(q).mul(lacunarity).add(vec2(17.3, 9.1));
        amp *= gain;
    }
    return sum.div(norm);
};

// 능선형 노이즈: 0.5 등고선을 따라 밝은 선이 생긴다.
export const ridge = (n) => abs(n.mul(2.0).sub(1.0)).oneMinus();
