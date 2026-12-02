// 방향 벡터 기반 별밭. 3D 격자 칸마다 별 하나를 두고, 시선 방향이 그 근처를 지나면 찍는다.
// pixelAngle: 드로잉 버퍼 1픽셀이 차지하는 각도(라디안 근사). 별 크기를 해상도와 무관하게 유지한다.
import { Fn, vec3, sin, fract, floor, pow, mix, length, smoothstep } from 'three/tsl';
import { hash12, hash33 } from './noise.js';

export function makeStars(uTime, pixelAngle) {
    return Fn(([dir, scale]) => {
        const q = dir.mul(scale).toVar();
        const id = floor(q).toVar();
        const f = fract(q).sub(0.5);
        const h = hash33(id).toVar();
        const d = length(f.sub(h.sub(0.5).mul(0.6)));
        const r = scale.mul(pixelAngle).mul(1.2);
        const m = hash12(id.xy.add(id.z.mul(17.17))).toVar();
        const mag = pow(m, 30.0).mul(6.0).add(pow(m, 12.0).mul(0.40));
        const twinkle = sin(uTime.mul(h.x.mul(1.6).add(0.4)).add(h.y.mul(6.283))).mul(0.25).add(0.75);
        const tint = mix(vec3(0.72, 0.82, 1.0), vec3(1.0, 0.86, 0.70), h.x);
        return tint.mul(smoothstep(r, r.mul(0.25), d).mul(mag).mul(twinkle));
    });
}
