// 필요한 모듈들을 가져옵니다.
const express = require('express');
const http = require('http');
const { Server } = require("socket.io");
const path = require('path');
const fs = require('fs');
const ping = require('ping');
const fetch = require('node-fetch');

// Express 앱과 HTTP 서버를 생성합니다.
const app = express();
const server = http.createServer(app);
// Socket.IO 서버를 생성하고 CORS 설정을 추가합니다.
const io = new Server(server);

const PORT = process.env.PORT || 3000;

// 'public' 디렉토리의 정적 파일들을 서비스합니다.
app.use(express.static(path.join(__dirname, 'public')));

// 배경(wallpaper)이 쓰는 three.js를 빌드 도구 없이 그대로 서비스합니다.
const threeDir = path.join(__dirname, 'node_modules', 'three');
app.use('/vendor/three/build', express.static(path.join(threeDir, 'build')));
app.use('/vendor/three/addons', express.static(path.join(threeDir, 'examples', 'jsm')));

// 공유될 영상의 현재 상태를 서버에 저장합니다.
// 이렇게 하면 새로운 클라이언트가 접속했을 때 현재 상태를 즉시 전달할 수 있습니다.
let sharedState = {
    videoId: 'M7lc1UVf-VE', // 기본 영상 ID (싸이 - 강남스타일)
    time: 0,
    isPlaying: false,
};

// API: 서버 온라인 상태 확인
app.get('/api/server-status', async (req, res) => {
    try {
        const config = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
        const promises = config.servers.map(host => ping.promise.probe(host));
        const results = await Promise.all(promises);
        const statuses = results.map(result => ({
            host: result.host,
            isAlive: result.alive,
            time: result.time,
        }));
        res.json(statuses);
    } catch (error) {
        console.error('Error reading config or pinging servers:', error);
        res.status(500).json({ error: 'Failed to get server status' });
    }
});

// API: 날씨 정보 가져오기 (클라이언트의 CORS 이슈를 피하기 위해 서버에서 요청)
app.get('/api/weather', async (req, res) => {
    // 받은 값을 그대로 URL에 붙이면 다른 파라미터를 끼워 넣을 수 있으므로 숫자로 바꿔 범위를 확인합니다.
    const { lat, lon } = req.query;
    const latitude = Number(lat);
    const longitude = Number(lon);
    if (!lat || !lon || !Number.isFinite(latitude) || !Number.isFinite(longitude)
        || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
        return res.status(400).json({ error: 'Valid latitude and longitude are required' });
    }
    try {
        const query = new URLSearchParams({ latitude, longitude, current_weather: 'true' });
        const weatherResponse = await fetch(`https://api.open-meteo.com/v1/forecast?${query}`);
        const weatherData = await weatherResponse.json();
        res.json(weatherData);
    } catch (error) {
        console.error('Error fetching weather data:', error);
        res.status(500).json({ error: 'Failed to get weather data' });
    }
});


// 없는 API나 라이브러리 파일을 요청하면 index.html 대신 404로 답합니다.
app.use(['/api', '/vendor'], (req, res) => res.sendStatus(404));

// 메인 라우트: 그 밖의 경로(/host 포함)는 모두 index.html을 보여줍니다.
app.get('/{*path}', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});


// Socket.IO 연결 처리
io.on('connection', (socket) => {
    console.log('A user connected:', socket.id);

    // 새로운 클라이언트에게 현재 공유 상태를 전송합니다.
    socket.emit('server:initState', sharedState);

    // 호스트로부터 상태 업데이트를 받습니다.
    socket.on('host:updateState', (newState) => {
        // 받은 정보로 서버의 공유 상태를 업데이트합니다.
        sharedState = { ...sharedState, ...newState };
        
        // 보낸 호스트를 제외한 모든 클라이언트에게 업데이트된 상태를 브로드캐스트합니다.
        socket.broadcast.emit('server:updateState', newState);
    });

    // 클라이언트 연결이 끊겼을 때 처리합니다.
    socket.on('disconnect', () => {
        console.log('User disconnected:', socket.id);
    });
});

// 서버를 3000번 포트에서 실행합니다.
server.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
});
