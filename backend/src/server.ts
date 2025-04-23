import express from 'express';
import http from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import cors from 'cors';
import dotenv from 'dotenv';
import axios from 'axios'; // axios import
import fs from 'fs'; // fs 모듈 추가
import path from 'path'; // path 모듈 추가

dotenv.config();

const app = express();
app.use(cors()); // 개발 중 편의를 위해 모든 출처 허용 (배포 시에는 특정 출처만 허용하도록 변경)
const server = http.createServer(app);
const io = new SocketIOServer(server, {
    cors: {
        origin: "*", // 개발 중 편의를 위해 모든 출처 허용 (배포 시에는 프론트엔드 주소로 변경)
        methods: ["GET", "POST"]
    }
});

// 현재 공유 중인 영상 상태 저장 (간단한 인메모리 방식)
interface VideoState {
    videoId: string | null;
    isPlaying: boolean;
    currentTime: number;
    lastUpdateBy: string | null; // 어떤 소켓이 마지막으로 업데이트했는지 (선택적: 자기 자신 업데이트 방지용)
}

let currentVideoState: VideoState = {
    videoId: null,
    isPlaying: false,
    currentTime: 0,
    lastUpdateBy: null,
};

io.on('connection', (socket: Socket) => {
    console.log('클라이언트 연결:', socket.id);

    // 새로운 클라이언트에게 현재 영상 상태 전송
    if (currentVideoState.videoId) {
        socket.emit('initialState', currentVideoState);
        console.log(`초기 상태 전송 to ${socket.id}:`, currentVideoState);
    } else {
        // 공유 중인 영상이 없으면 URL 입력 요청 (클라이언트에서 처리)
        socket.emit('requestUrlInput');
        console.log(`URL 입력 요청 to ${socket.id}`);
    }


    // 클라이언트로부터 영상 변경 요청 수신
    socket.on('changeVideo', (newVideoUrl: string) => {
        console.log(`영상 변경 요청 from ${socket.id}:`, newVideoUrl);
        try {
            const url = new URL(newVideoUrl);
            let videoId: string | null = null;

            if (url.hostname === 'youtu.be') {
                videoId = url.pathname.substring(1);
            } else if (url.hostname.includes('youtube.com') && url.searchParams.has('v')) {
                videoId = url.searchParams.get('v');
            }

            if (videoId) {
                console.log(`새로운 영상 ID: ${videoId}`);
                currentVideoState = {
                    videoId: videoId,
                    isPlaying: false, // 새 영상은 기본적으로 정지 상태
                    currentTime: 0,
                    lastUpdateBy: socket.id,
                };
                // 모든 클라이언트에게 영상 변경 알림
                io.emit('videoChanged', currentVideoState);
                console.log('모든 클라이언트에게 videoChanged 이벤트 전송');
            } else {
                 socket.emit('invalidUrl', '유효하지 않은 유튜브 URL입니다.');
                 console.log(`잘못된 URL from ${socket.id}: ${newVideoUrl}`);
            }
        } catch (error) {
            socket.emit('invalidUrl', 'URL 처리 중 오류가 발생했습니다.');
            console.error(`URL 처리 오류 from ${socket.id}:`, error);
        }
    });

    // 클라이언트로부터 영상 상태 변경 수신
    socket.on('videoStateChange', (newState: Partial<VideoState>) => {
        console.log(`상태 변경 수신 from ${socket.id}:`, newState);
        // 현재 상태 업데이트
        currentVideoState = { ...currentVideoState, ...newState, lastUpdateBy: socket.id };

        // 변경을 요청한 클라이언트를 제외하고 다른 모든 클라이언트에게 상태 업데이트 전파
        // io.emit 대신 socket.broadcast.emit 사용 시 보낸 사람 제외하고 보냄
        // 여기서는 모든 클라이언트에게 보내고 클라이언트에서 자기 자신 업데이트 방지 로직 추가 고려
        io.emit('videoStateUpdate', currentVideoState);
        // console.log(`모든 클라이언트에게 videoStateUpdate 이벤트 전송 (요청자 포함)`);
    });

    socket.on('disconnect', () => {
        console.log('클라이언트 연결 해제:', socket.id);
        // 필요하다면 연결 해제 시 로직 추가 (예: 모든 연결 해제 시 상태 초기화)
        // if (io.engine.clientsCount === 0) {
        //     currentVideoState = { videoId: null, isPlaying: false, currentTime: 0, lastUpdateBy: null };
        //     console.log("모든 클라이언트 연결 해제됨, 상태 초기화");
        // }
    });
});

app.get('/api/weather', async (req, res) => {
    const location = process.env.REACT_APP_WEATHER_LOCATION || 'Seoul'; // .env 또는 기본값
    const apiKey = process.env.OPENWEATHER_API_KEY;

    if (!apiKey) {
        console.log(apiKey)

        return res.status(500).json({ error: 'Weather API key is not configured.' });
    }

    const url = `https://api.openweathermap.org/data/2.5/weather?q=${location}&appid=${apiKey}&units=metric&lang=en`;

    try {
        const response = await axios.get(url);
        const data = response.data;
        // 필요한 정보만 가공하여 전달
        const weatherData = {
            temp: data.main.temp,
            description: data.weather[0].description,
            icon: data.weather[0].icon,
            location: data.name,
        };
        res.json(weatherData);
    } catch (error) {
        console.error('날씨 API 호출 오류:', error);
        // axios 에러 응답 상세 내용 확인
        if (axios.isAxiosError(error) && error.response) {
             console.error('API 응답 상태:', error.response.status);
             console.error('API 응답 데이터:', error.response.data);
             return res.status(error.response.status).json({ error: 'Failed to fetch weather data', details: error.response.data });
        }
        res.status(500).json({ error: 'Failed to fetch weather data' });
    }
});

// 서버 정의 타입
interface ServerDefinition {
    name: string;
    url: string;
  }
// 서버 목록 로드 함수
const loadServerDefinitions = (): ServerDefinition[] => {
  try {
    const filePath = path.join(__dirname, '../servers.json'); // tsconfig의 outDir 고려 필요, 또는 절대 경로 사용
    // 혹은 const filePath = path.resolve(__dirname, '..', 'servers.json');
    const fileContent = fs.readFileSync(filePath, 'utf-8');
    const servers: ServerDefinition[] = JSON.parse(fileContent);
      // 간단한 유효성 검사 (선택적)
      if (!Array.isArray(servers) || servers.some(s => typeof s.name !== 'string' || typeof s.url !== 'string')) {
          console.error('servers.json 파일 형식이 잘못되었습니다.');
        return [];
    }
    return servers;
  } catch (error) {
    console.error('servers.json 파일을 읽거나 파싱하는 데 실패했습니다:', error);
    return [];
  }
};

app.get('/api/server-status', async (req, res) => {
    const serverDefinitions = loadServerDefinitions(); // 파일에서 서버 목록 로드

    if (serverDefinitions.length === 0) {
        return res.json([]);
    }

    const results: ServerCheckResult[] = await Promise.all(
        serverDefinitions.map(async (serverDef): Promise<ServerCheckResult> => {
            const { name, url } = serverDef; // 이름과 URL 분리
            try {
                const response = await axios.get(url, {
                    timeout: 5000,
                    validateStatus: (status) => true,
                });

                if (response.status >= 200 && response.status < 300) {
                    return { name, url, status: 'online', statusCode: response.status };
                } else {
                    console.warn(`경고 상태 ${name} (${url}): 상태 코드 ${response.status}`);
                    return { name, url, status: 'warning', statusCode: response.status };
                }
            } catch (error) {
                let errorMessage = 'Unknown error';
                 // ... (이전 에러 처리 로직 동일) ...
                console.error(`HTTP 요청 실패 ${name} (${url}): ${errorMessage}`);
                return { name, url, status: 'offline', error: errorMessage };
            }
        })
    );

    res.json(results);
});

const PORT = process.env.PORT || 4000;
const HOST = process.env.HOST || 'localhost'; // .env 또는 기본값
server.listen(PORT, HOST, () => {
    console.log(`서버가 ${HOST}:${PORT}에서 실행 중입니다.`);
});
