// 배경 엔진: 렌더러, 후처리, 씬 전환, 프레임 상한, 해상도 자동 조절.
import * as THREE from 'three/webgpu';
import {
    pass, uniform, screenUV, screenCoordinate, vec2, vec4, length, smoothstep,
    renderOutput, interleavedGradientNoise,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

export const FPS_CHOICES = [30, 60];

const STORE_KEY = 'aod.wallpaper';
const DEFAULTS = { scene: 'aurora', fps: 30 };
const FADE_MS = 500;

// 셰이더의 시간 유니폼은 float32라서 값이 커질수록 애니메이션이 계단식으로 끊긴다(하루 반쯤이면 눈에 띈다).
// 이 주기마다 화면을 잠깐 어둡게 한 뒤 시간을 0으로 되감는다.
const TIME_WRAP_S = 4 * 3600;

// 해상도 자동 조절. 부하 = GPU가 한 프레임을 끝내는 시간 / 프레임 간격.
const MIN_SCALE = 0.45;
const SCALE_STEP = 0.85;
const LOAD_WINDOW_MS = 2000; // 이 시간 동안 잰 값의 중앙값으로 판단한다
const LOAD_MIN_SAMPLES = 5;
const LOAD_HIGH = 0.9;      // 2회 연속 넘으면 한 단계 낮춘다
const LOAD_LOW = 0.45;      // UP_RUNS회 연속 밑돌면 한 단계 올린다(올려도 LOAD_HIGH에 닿지 않는 여유)
const UP_RUNS = 5;
const UP_RUNS_MAX = 1800;   // 올리자마자 다시 내려가면 대기를 두 배씩 늘린다. 상한은 약 1시간

function loadSettings() {
    let saved = {};
    try {
        saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
    } catch { /* 저장소를 못 쓰면 기본값으로 동작한다 */ }
    return { ...DEFAULTS, ...saved };
}

const clampParam = (p, v) => Math.min(p.max, Math.max(p.min, v));

// 씬이 내놓은 조절 값 목록(def.params)에 저장된 값을 입힌다. 저장된 값이 숫자가 아니면 씬의 기본값을 쓴다.
function paramValues(def, saved) {
    const out = {};
    for (const p of def.params || []) {
        const v = saved?.[p.id];
        out[p.id] = Number.isFinite(v) ? clampParam(p, v) : p.value;
    }
    return out;
}

// 방금 제출한 프레임을 GPU가 끝내면 풀리는 Promise를 돌려준다. 값이 false면 잴 수 없었다는 뜻이다.
// rAF 간격과 달리 화면 주사율이나 브라우저의 프레임 제한에 영향을 받지 않는다.
function gpuDone(renderer) {
    const backend = renderer.backend;
    if (backend.isWebGPUBackend) return () => backend.device.queue.onSubmittedWorkDone().then(() => true);
    const gl = backend.gl;
    return () => new Promise((resolve) => {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (!sync) return resolve(false);
        gl.flush();
        const started = performance.now();
        const poll = () => {
            if (gl.isContextLost()) return resolve(false);
            // 1초를 넘기면 그만 기다리고 그 시간을 그대로 부하로 친다.
            const done = gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.SIGNALED;
            if (!done && performance.now() - started < 1000) return setTimeout(poll, 2);
            gl.deleteSync(sync);
            resolve(true);
        };
        setTimeout(poll, 2);
    });
}

export async function createWallpaper(canvas, scenes) {
    const settings = loadSettings();
    if (!scenes.some((s) => s.id === settings.scene)) settings.scene = scenes[0].id;
    if (!FPS_CHOICES.includes(settings.fps)) settings.fps = DEFAULTS.fps;
    // 씬별 조절 값: { 씬 id: { 값 id: 숫자 } }
    if (!settings.params || typeof settings.params !== 'object' || Array.isArray(settings.params)) settings.params = {};

    const renderer = new THREE.WebGPURenderer({ canvas, antialias: false });
    await renderer.init();
    renderer.toneMapping = THREE.NeutralToneMapping;
    const waitGpu = gpuDone(renderer);

    // 모든 씬이 공유하는 유니폼
    const ctx = {
        renderer,
        uTime: uniform(0),
        uPointer: uniform(new THREE.Vector2()),
        uAspect: uniform(1),
        uPixel: uniform(1 / 1080), // 드로잉 버퍼 1픽셀의 화면 높이 대비 크기
    };
    const uFrame = uniform(0);

    let active = null;      // { def, inst, values, pipeline, nodes }
    let scale = 1;          // 해상도 자동 조절 배율
    let switching = false;

    function applySize() {
        const w = canvas.clientWidth || window.innerWidth;
        const h = canvas.clientHeight || window.innerHeight;
        const base = active?.inst.renderScale ?? 1;
        const ratio = Math.min(window.devicePixelRatio || 1, 1.5) * base * scale;
        renderer.setPixelRatio(ratio);
        renderer.setSize(w, h, false);
        ctx.uAspect.value = w / h;
        ctx.uPixel.value = 1 / Math.max(1, h * ratio);
        active?.inst.resize?.(w, h);
    }

    function buildPipeline(inst) {
        const post = { bloom: 0.6, radius: 0.6, threshold: 0.5, vignette: 0.35, grain: 0.022, ...inst.post };
        const pipeline = new THREE.RenderPipeline(renderer);
        const scenePass = pass(inst.scene, inst.camera);
        const color = scenePass.getTextureNode('output');
        const bloomPass = bloom(color, post.bloom, post.radius, post.threshold);

        const vig = smoothstep(0.95, 0.3, length(screenUV.sub(0.5).mul(vec2(1.0, 0.85))))
            .mul(post.vignette).add(1 - post.vignette);
        const display = renderOutput(color.add(bloomPass).mul(vig));
        // 톤매핑 이후에 넣는 미세 그레인: 밴딩을 가리고 정지 화면의 번인을 줄인다.
        const grain = interleavedGradientNoise(screenCoordinate.add(uFrame.mul(vec2(5.588, 3.177))))
            .sub(0.5).mul(post.grain);

        pipeline.outputColorTransform = false;
        pipeline.outputNode = vec4(display.rgb.add(grain), 1.0);
        return { pipeline, nodes: [scenePass, bloomPass] };
    }

    function teardown() {
        if (!active) return;
        active.nodes.forEach((n) => n.dispose?.());
        active.pipeline.dispose?.();
        // 배경 노드가 dispose를 알려야 렌더러가 배경용 메쉬와 캐시를 놓는다.
        active.inst.scene.backgroundNode?.dispose?.();
        active.inst.dispose?.();
        active = null;
    }

    function mount(id) {
        const def = scenes.find((s) => s.id === id) || scenes[0];
        teardown();
        scale = 1;
        resetLoad();
        const values = paramValues(def, settings.params[def.id]);
        const inst = def.create(ctx, values);
        active = { def, inst, values, ...buildPipeline(inst) };
        applySize();
        settings.scene = def.id;
    }

    // ── 부하 측정과 해상도 조절 ──────────────────────────────
    const samples = [];
    let sampling = false;
    let epoch = 0;          // 올리면 진행 중이던 측정이 버려진다(해상도·fps·씬이 바뀌었을 때)
    let windowStart = 0;
    let upRuns = UP_RUNS;   // 올리기 전에 기다릴 구간 수
    let sinceUp = Infinity; // 마지막으로 올린 뒤 지난 구간 수
    let highRuns = 0;
    let lowRuns = 0;
    let gpuMs = 0;          // 마지막 판단에 쓴 프레임당 GPU 시간(중앙값)

    function resetSamples() {
        epoch++;
        windowStart = performance.now();
        samples.length = 0;
        highRuns = 0;
        lowRuns = 0;
    }

    // 씬이나 fps가 바뀌면 부하 조건이 달라지므로 올림 대기까지 처음으로 돌린다.
    function resetLoad() {
        resetSamples();
        upRuns = UP_RUNS;
        sinceUp = Infinity;
    }

    function rescale(next) {
        scale = next;
        resetSamples();
        applySize();
    }

    function judgeLoad() {
        samples.sort((a, b) => a - b);
        gpuMs = samples[samples.length >> 1];
        samples.length = 0;
        windowStart = performance.now();
        const load = gpuMs / (1000 / settings.fps);
        highRuns = load > LOAD_HIGH ? highRuns + 1 : 0;
        lowRuns = load < LOAD_LOW ? lowRuns + 1 : 0;
        sinceUp++;
        if (highRuns >= 2 && scale > MIN_SCALE) {
            // 올린 직후에 다시 내려가는 것은 그 해상도를 감당하지 못한다는 뜻이다. 오르내림을 반복하지 않게 한다.
            if (sinceUp <= UP_RUNS) upRuns = Math.min(upRuns * 2, UP_RUNS_MAX);
            rescale(Math.max(MIN_SCALE, scale * SCALE_STEP));
        } else if (lowRuns >= upRuns && scale < 1) {
            sinceUp = 0;
            rescale(Math.min(1, scale / SCALE_STEP));
        }
    }

    function sampleLoad() {
        if (sampling) return;
        sampling = true;
        const started = performance.now();
        const at = epoch;
        waitGpu().then((ok) => {
            sampling = false;
            if (!ok || at !== epoch) return;
            const now = performance.now();
            samples.push(now - started);
            if (now - windowStart >= LOAD_WINDOW_MS && samples.length >= LOAD_MIN_SAMPLES) judgeLoad();
        });
    }

    // ── 루프 ────────────────────────────────────────────────
    let t = 0;
    let due = 0;            // 다음 프레임을 그릴 시각
    let lastFrame = 0;
    const pointerTarget = new THREE.Vector2();

    function render(dt) {
        t += dt;
        ctx.uTime.value = t;
        uFrame.value = (uFrame.value + 1) % 1024;
        ctx.uPointer.value.lerp(pointerTarget, 1 - Math.exp(-dt * 1.5));
        // 씬이 따로 쌓는 시간이 정밀도 한계에 닿으면 update가 true를 돌려준다. 그러면 시각을 되감는다.
        const rewind = active.inst.update?.(t, dt) === true;
        active.pipeline.render();
        return rewind;
    }

    function tick(now) {
        if (!active || switching) return;
        const interval = 1000 / settings.fps;
        if (now < due - interval * 0.1) return;
        // 늦은 만큼은 예정 시각에 이어 붙여야 주사율이 fps의 배수가 아닌 화면에서도 평균 fps가 맞는다.
        // 이르게 그린 경우는 지금 시각에 맞춘다. 이어 붙이면 주사율이 fps보다 조금 빠른 화면에서 어긋남이 쌓여 프레임이 빠진다.
        due = now > due && now - due < interval ? due + interval : now + interval;
        const dt = lastFrame ? Math.min(now - lastFrame, 100) / 1000 : 0;
        lastFrame = now;
        const rewind = render(dt);
        sampleLoad();
        if (t > TIME_WRAP_S || rewind) fadeThrough(() => { t = 0; }).catch((err) => console.error('[wallpaper]', err));
    }

    function setRunning(on) {
        due = 0;
        lastFrame = 0;
        resetSamples();
        renderer.setAnimationLoop(on ? tick : null);
    }

    function save() {
        try {
            localStorage.setItem(STORE_KEY, JSON.stringify(settings));
        } catch { /* 저장소를 못 쓰면 이번 세션에만 적용된다 */ }
    }

    const wait = (ms) => new Promise((r) => setTimeout(r, ms));

    // 화면을 어둡게 한 사이에 change를 적용한다. 이미 전환 중이면 아무것도 하지 않고 false를 돌려준다.
    async function fadeThrough(change) {
        if (switching) return false;
        switching = true;
        canvas.style.opacity = '0';
        await wait(FADE_MS);
        try {
            change();
            render(0);
        } finally {
            switching = false;
            lastFrame = 0;
            canvas.style.opacity = '1';
        }
        return true;
    }

    const api = {
        scenes: scenes.map(({ id, name }) => ({ id, name })),
        settings,
        get backend() { return renderer.backend.isWebGPUBackend ? 'webgpu' : 'webgl2'; },
        get resolution() {
            const s = renderer.getDrawingBufferSize(new THREE.Vector2());
            return { width: s.x, height: s.y, scale };
        },
        get gpuMs() { return gpuMs; },
        get time() { return t; },
        async setScene(id) {
            if (id === settings.scene) return;
            if (await fadeThrough(() => { mount(id); t = 0; })) save();
        },
        setFps(fps) {
            if (!FPS_CHOICES.includes(fps)) return;
            settings.fps = fps;
            resetLoad();
            save();
        },
        // 지금 씬에서 조절할 수 있는 값 목록(현재 값 포함). 조절 값이 없는 씬은 빈 배열이다.
        get params() {
            return (active?.def.params || []).map((p) => ({ ...p, value: active.values[p.id] }));
        },
        setParam(id, value) {
            const p = (active?.def.params || []).find((x) => x.id === id);
            if (!p || !Number.isFinite(value)) return;
            active.values[id] = clampParam(p, value);
            active.inst.setParam?.(id, active.values[id]);
            settings.params[active.def.id] = { ...active.values };
            save();
        },
        // 검증용: 애니메이션 시각을 옮긴다.
        seek(seconds) {
            t = seconds;
        },
    };

    window.addEventListener('resize', applySize);
    window.addEventListener('pointermove', (e) => {
        pointerTarget.set((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
    });
    document.addEventListener('visibilitychange', () => setRunning(!document.hidden));

    canvas.style.transition = `opacity ${FADE_MS}ms ease`;
    canvas.style.opacity = '0';
    mount(settings.scene);
    render(0);
    canvas.style.opacity = '1';
    setRunning(!document.hidden);
    return api;
}
