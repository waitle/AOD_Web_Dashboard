import express from 'express';
import http from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import cors from 'cors';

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

const PORT = process.env.PORT || 4000;
server.listen(PORT, () => {
    console.log(`서버가 http://localhost:${PORT} 에서 실행 중입니다.`);
});