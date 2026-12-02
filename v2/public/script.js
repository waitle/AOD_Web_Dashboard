// 배경 모듈(three.js) 다운로드를 기다리지 않도록 load가 아니라 DOMContentLoaded에서 시작한다.
document.addEventListener('DOMContentLoaded', function () {
    // --- 변수 및 요소 초기화 ---
    const socket = io();
    const isHost = window.location.pathname.includes('/host');
    let player;
    let playerReady = false;         // onReady 전에는 플레이어 메서드가 아직 없다
    let pendingUpdate = null;        // 준비 전에 받은 서버 상태. 준비되면 적용한다
    let internalStateChange = false; // 스크립트에 의한 변경인지, 사용자 입력인지 구분

    const clockElement = document.getElementById('clock');
    const weatherInfoElement = document.getElementById('weather-info');
    const serverStatusListElement = document.getElementById('server-status-list');
    const hostControls = document.getElementById('host-controls');

    // --- YouTube IFrame API 로딩 ---
    const tag = document.createElement('script');
    tag.src = "https://www.youtube.com/iframe_api";
    const firstScriptTag = document.getElementsByTagName('script')[0];
    firstScriptTag.parentNode.insertBefore(tag, firstScriptTag);

    // API가 준비되면 호출될 전역 함수
    // API 로딩과 서버의 초기 상태 수신 중 어느 쪽이 먼저 끝나도 플레이어가 생성되도록 한다.
    let pendingInitState = null;
    window.onYouTubeIframeAPIReady = function () {
        if (pendingInitState) {
            createPlayer(pendingInitState.videoId, pendingInitState.time, pendingInitState.isPlaying);
            pendingInitState = null;
        }
    };

    function createPlayer(videoId, time, isPlaying) {
        if (player) {
            player.destroy();
        }
        playerReady = false;

        const playerVars = {
            'autoplay': isPlaying ? 1 : 0,
            'controls': isHost ? 1 : 0, // 호스트에게만 컨트롤 바 표시
            'rel': 0, // 관련 동영상 표시 안함
            'iv_load_policy': 3,
        };

        // 클라이언트의 경우 화질을 480p로 제안
        if (!isHost) {
            playerVars.vq = 'large'; // 'large'는 480p에 해당
        }

        player = new YT.Player('player', {
            height: '100%',
            width: '100%',
            videoId: videoId,
            playerVars: playerVars,
            events: {
                'onReady': (event) => onPlayerReady(event, time, isPlaying),
                'onStateChange': onPlayerStateChange
            }
        });
    }

    // --- 플레이어 이벤트 핸들러 ---
    function onPlayerReady(event, time, isPlaying) {
        playerReady = true;
        if (pendingUpdate) {
            const state = pendingUpdate;
            pendingUpdate = null;
            applyState(state);
        }
    }

    // 호스트인 경우 주기적으로 자신의 재생 시간을 서버로 보냄.
    // 플레이어는 재연결 때마다 다시 만들어지므로 타이머는 여기서 한 번만 건다.
    let lastSentTime = 0;
    if (isHost) {
        setInterval(() => {
            if (!playerReady) return;
            const currentTime = player.getCurrentTime();
            // 상태가 변경되었을 때만 전송하여 부하를 줄임
            if (Math.abs(currentTime - lastSentTime) > 1) {
                socket.emit('host:updateState', { time: currentTime });
                lastSentTime = currentTime;
            }
        }, 1000);
    }


    function onPlayerStateChange(event) {
        if (internalStateChange) {
            internalStateChange = false;
            return;
        }

        if (isHost) {
            const isPlaying = event.data === YT.PlayerState.PLAYING;
            const time = player.getCurrentTime();
            console.log('Host action detected. Emitting state:', { isPlaying, time });
            socket.emit('host:updateState', { isPlaying, time });
        }
    }


    // --- Socket.IO 이벤트 리스너 ---
    socket.on('server:initState', (state) => {
        console.log('Received initial state from server:', state);
        pendingUpdate = null; // 초기 상태가 더 최신이므로 그 전에 보관한 갱신은 버린다
        if (window.YT && window.YT.Player) {
            createPlayer(state.videoId, state.time, state.isPlaying);
        } else {
            pendingInitState = state;
        }
    });

    socket.on('server:updateState', (state) => {
        console.log('Received update from server:', state);
        if (!playerReady) {
            // 부분 갱신(시간만, 재생 여부만)이 이어서 올 수 있으므로 합쳐 둔다.
            pendingUpdate = { ...pendingUpdate, ...state };
            return;
        }
        applyState(state);
    });

    function applyState(state) {
        internalStateChange = true;

        // 비디오 ID 변경 처리
        if (state.videoId && player.getVideoData().video_id !== state.videoId) {
            if (state.isPlaying) {
                player.loadVideoById(state.videoId, state.time);
            } else {
                player.cueVideoById(state.videoId, state.time);
            }
        }
        else {
            // 재생/일시정지 상태 변경 처리
            let seeked = false;
            if (typeof state.isPlaying === 'boolean') {
                const playerStatus = player.getPlayerState();
                if (state.isPlaying && playerStatus !== YT.PlayerState.PLAYING) {
                    player.seekTo(state.time, true);
                    player.playVideo();
                    seeked = true;
                } else if (!state.isPlaying && playerStatus === YT.PlayerState.PLAYING) {
                    player.pauseVideo();
                    player.seekTo(state.time, true);
                    seeked = true;
                }
            }
            // 시간 동기화 처리 (네트워크 지연으로 인한 무한 루프 방지)
            // 재생 상태가 이미 같아서 위에서 이동하지 않은 경우에도 시간은 맞춘다.
            if (!seeked && typeof state.time === 'number') {
                const timeDifference = Math.abs(player.getCurrentTime() - state.time);
                if (timeDifference > 2.0) { // 2초 이상 차이날 때만 동기화
                    console.log(`Syncing time. Difference: ${timeDifference.toFixed(2)}s`);
                    player.seekTo(state.time, true);
                }
            }
        }

        // internalStateChange 플래그를 짧은 시간 후에 false로 되돌림
        setTimeout(() => internalStateChange = false, 150);
    }


    // --- UI 기능 ---

    // 1. 호스트 컨트롤
    if (isHost) {
        hostControls.classList.remove('hidden');
        document.getElementById('change-video-btn').addEventListener('click', () => {
            const urlInput = document.getElementById('video-url-input');
            let videoId = urlInput.value.trim();
            // 유튜브 URL에서 비디오 ID 추출
            if (videoId.includes('v=')) {
                videoId = new URL(videoId).searchParams.get('v');
            } else if (videoId.includes('youtu.be/')) {
                videoId = videoId.split('youtu.be/')[1].split('?')[0];
            }
            if (videoId) {
                socket.emit('host:updateState', { videoId: videoId, time: 0, isPlaying: true });
                urlInput.value = '';
            }
        });
    }

    // 2. 현재 시각
    function updateClock() {
        const now = new Date();
        const hours = String(now.getHours()).padStart(2, '0');
        const minutes = String(now.getMinutes()).padStart(2, '0');
        const seconds = String(now.getSeconds()).padStart(2, '0');
        clockElement.textContent = `${hours}:${minutes}:${seconds}`;
    }
    setInterval(updateClock, 1000);
    updateClock();

    // 3. 날씨 정보
    function fetchWeather() {
        navigator.geolocation.getCurrentPosition(position => {
            const { latitude, longitude } = position.coords;
            fetch(`/api/weather?lat=${latitude}&lon=${longitude}`)
                .then(response => response.json())
                .then(data => {
                    if (data.error) {
                         weatherInfoElement.innerHTML = `<p class="text-red-500">${data.error}</p>`;
                         return;
                    }
                    const { temperature, weathercode } = data.current_weather;
                    weatherInfoElement.innerHTML = `
                        <p class="text-2xl font-semibold">${temperature}°C</p>
                        <p class="text-gray-500 dark:text-gray-400">${getWeatherDescription(weathercode)}</p>
                    `;
                })
                .catch(err => {
                    weatherInfoElement.innerHTML = `<p class="text-red-500">Failed to load weather.</p>`;
                    console.error('Weather fetch error:', err);
                });
        }, error => {
            weatherInfoElement.innerHTML = `<p class="text-yellow-500">Could not get location.</p>`;
        });
    }

    function getWeatherDescription(code) {
        const descriptions = { 0: "Clear sky", 1: "Mainly clear", 2: "Partly cloudy", 3: "Overcast", 45: "Fog", 48: "Depositing rime fog", 51: "Light drizzle", 53: "Moderate drizzle", 55: "Dense drizzle", 61: "Slight rain", 63: "Moderate rain", 65: "Heavy rain", 80: "Slight rain showers", 81: "Moderate rain showers", 82: "Violent rain showers", 95: "Thunderstorm" };
        return descriptions[code] || "Unknown weather";
    }
    fetchWeather();
    setInterval(fetchWeather, 600000); // 10분마다 갱신

    // 4. 서버 상태
    function fetchServerStatus() {
        fetch('/api/server-status')
            .then(response => response.json())
            .then(data => {
                 if (data.error) {
                    serverStatusListElement.innerHTML = `<li><p class="text-red-500">${data.error}</p></li>`;
                    return;
                 }
                serverStatusListElement.innerHTML = data.map(server => `
                    <li class="flex justify-between items-center">
                        <span>${server.host}</span>
                        ${server.isAlive
                            ? `<span class="font-semibold text-green-500">Online (${server.time}ms)</span>`
                            : `<span class="font-semibold text-red-500">Offline</span>`
                        }
                    </li>
                `).join('');
            })
            .catch(err => {
                 serverStatusListElement.innerHTML = `<li><p class="text-red-500">Failed to load status.</p></li>`;
                console.error('Server status fetch error:', err);
            });
    }
    fetchServerStatus();
    setInterval(fetchServerStatus, 30000); // 30초마다 갱신


    // 5. 다크/라이트 모드 토글
    const themeToggleBtn = document.getElementById('theme-toggle-btn');
    const lightIcon = document.getElementById('theme-icon-light');
    const darkIcon = document.getElementById('theme-icon-dark');

    themeToggleBtn.addEventListener('click', () => {
        document.documentElement.classList.toggle('dark');
        lightIcon.classList.toggle('hidden');
        darkIcon.classList.toggle('hidden');
    });

    // 6. 전체화면 토글
    const fullscreenBtn = document.getElementById('fullscreen-btn');
    fullscreenBtn.addEventListener('click', () => {
        if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen().catch(err => {
                alert(`Error attempting to enable full-screen mode: ${err.message} (${err.name})`);
            });
        } else {
            document.exitFullscreen().catch(() => {});
        }
    });
});
