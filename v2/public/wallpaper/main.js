// 배경 엔진을 띄우고 헤더의 배경 선택 패널을 연결한다.
import { createWallpaper, FPS_CHOICES } from './engine.js';
import aurora from './scenes/aurora.js';
import galaxy from './scenes/galaxy.js';
import silk from './scenes/silk.js';
import rain from './scenes/rain.js';

const SCENES = [aurora, galaxy, silk, rain];
const report = (err) => console.error('[wallpaper]', err);

function chip(label, pressed, onClick) {
    const b = document.createElement('button');
    b.className = 'chip';
    b.textContent = label;
    b.setAttribute('aria-pressed', String(pressed));
    b.addEventListener('click', onClick);
    return b;
}

// 씬이 내놓은 조절 값 하나: 이름, 슬라이더, 현재 값. 움직이는 즉시 반영된다.
function slider(p, onInput) {
    const row = document.createElement('label');
    row.className = 'param';
    const name = document.createElement('span');
    name.textContent = p.name;
    const input = document.createElement('input');
    input.type = 'range';
    Object.assign(input, { min: p.min, max: p.max, step: p.step, value: p.value });
    const out = document.createElement('output');
    out.textContent = p.value.toFixed(2);
    out.setAttribute('aria-hidden', 'true');   // 값은 슬라이더가 직접 읽어 준다
    input.addEventListener('input', () => {
        out.textContent = input.valueAsNumber.toFixed(2);
        onInput(input.valueAsNumber);
    });
    row.append(name, input, out);
    return row;
}

function bindPanel(wp) {
    const btn = document.getElementById('wallpaper-btn');
    const panel = document.getElementById('wallpaper-panel');
    const sceneRow = document.getElementById('wallpaper-scenes');
    const fpsRow = document.getElementById('wallpaper-fps');
    const paramBox = document.getElementById('wallpaper-params');

    const draw = () => {
        const params = wp.params;
        paramBox.replaceChildren(...params.map((p) => slider(p, (v) => wp.setParam(p.id, v))));
        paramBox.classList.toggle('hidden', params.length === 0);
        sceneRow.replaceChildren(...wp.scenes.map((s) =>
            chip(s.name, s.id === wp.settings.scene, () => wp.setScene(s.id).catch(report).then(draw))));
        fpsRow.replaceChildren(...FPS_CHOICES.map((fps) =>
            chip(`${fps} fps`, fps === wp.settings.fps, () => { wp.setFps(fps); draw(); })));
    };
    draw();

    const toggle = (open) => {
        panel.classList.toggle('hidden', !open);
        btn.setAttribute('aria-expanded', String(open));
    };
    btn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggle(panel.classList.contains('hidden'));
    });
    panel.addEventListener('click', (e) => e.stopPropagation());
    document.addEventListener('click', () => toggle(false));
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || panel.classList.contains('hidden')) return;
        toggle(false);
        btn.focus();
    });
    btn.classList.remove('hidden');
}

createWallpaper(document.getElementById('wallpaper'), SCENES)
    .then((wp) => {
        window.wallpaper = wp;
        bindPanel(wp);
    })
    .catch(report);
