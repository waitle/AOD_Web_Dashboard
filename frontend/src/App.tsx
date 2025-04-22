import React, { useState, useEffect, useRef, useCallback } from 'react';
import io, { Socket } from 'socket.io-client';
import VideoPlayer from './components/VideoPlayer';
import UrlInput from './components/UrlInput';
import './App.css'; // 간단한 스타일링용 CSS 파일 (별도 생성 필요)

const SOCKET_SERVER_URL = 'http://localhost:4000'; // 백엔드 서버 주소

interface VideoState {
    videoId: string | null;
    isPlaying: boolean;
    currentTime: number;
    lastUpdateBy?: string | null; // 서버에서 오는 상태에 포함될 수 있음
}

function App() {
    const [socket, setSocket] = useState<Socket | null>(null);
    const [currentVideoState, setCurrentVideoState] = useState<VideoState>({
        videoId: null,
        isPlaying: false,
        currentTime: 0,
    });
    const [showUrlInput, setShowUrlInput] = useState<boolean>(true); // 초기엔 URL 입력창 표시
    const [errorMessage, setErrorMessage] = useState<string>('');

    // 플레이어 상태 동기화 시 로컬 변경과 서버 업데이트 충돌 방지 플래그
    const isLocalUpdateRef = useRef(false);
    // 마지막으로 받은 서버 시간 (탐색 동기화 오차 보정용)
    const lastServerTimeRef = useRef(0);


    // Socket.IO 연결 설정
    useEffect(() => {
        const newSocket = io(SOCKET_SERVER_URL);
        setSocket(newSocket);

        newSocket.on('connect', () => {
            console.log('소켓 서버 연결됨:', newSocket.id);
        });

        // 서버로부터 초기 상태 또는 URL 입력 요청 받기
        newSocket.on('initialState', (initialState: VideoState) => {
            console.log('초기 상태 수신:', initialState);
            setCurrentVideoState(initialState);
            lastServerTimeRef.current = initialState.currentTime;
            setShowUrlInput(false); // 영상 정보 있으면 플레이어 표시
            setErrorMessage('');
        });

        newSocket.on('requestUrlInput', () => {
            console.log('URL 입력 요청 수신');
            setShowUrlInput(true); // 영상 정보 없으면 URL 입력창 표시
            setErrorMessage('');
        });

        // 다른 사용자가 영상 변경 시
        newSocket.on('videoChanged', (newState: VideoState) => {
            console.log('영상 변경됨:', newState);
            // 로컬 상태 업데이트 방지 플래그 설정 (새 영상 로드 시 불필요할 수 있음)
            // isLocalUpdateRef.current = true;
            setCurrentVideoState(newState);
            lastServerTimeRef.current = newState.currentTime;
            setShowUrlInput(false);
            setErrorMessage('');
            // setTimeout(() => isLocalUpdateRef.current = false, 100); // 짧은 시간 후 해제
        });

        // 다른 사용자가 영상 상태 변경 시
        newSocket.on('videoStateUpdate', (newState: VideoState) => {
            // 내가 보낸 업데이트에 대한 응답은 무시 (lastUpdateBy 비교 또는 다른 방식 사용)
            // 여기서는 간단히 isLocalUpdateRef 플래그 사용
            if (isLocalUpdateRef.current) {
                 console.log('로컬 업데이트 반영 중, 서버 업데이트 무시');
                 return;
            }
            console.log('상태 업데이트 수신:', newState);
            setCurrentVideoState(newState);
            lastServerTimeRef.current = newState.currentTime;
        });

        newSocket.on('invalidUrl', (message: string) => {
            console.error('잘못된 URL:', message);
            setErrorMessage(message);
        });

        newSocket.on('disconnect', () => {
            console.log('소켓 서버 연결 끊김');
            // 필요 시 재연결 로직 추가
        });

        return () => {
            newSocket.disconnect();
        };
    }, []);

    // URL 입력 처리
    const handleUrlSubmit = useCallback((url: string) => {
        if (socket) {
            console.log('새 URL 전송:', url);
            socket.emit('changeVideo', url);
            setErrorMessage(''); // 이전 에러 메시지 초기화
        }
    }, [socket]);

    // 플레이어 상태 변경 처리 -> 서버로 전송
    const handlePlayerStateChange = useCallback((newState: Partial<VideoState>) => {
        if (socket) {
            // 상태 변경 직전에 플래그 설정
            isLocalUpdateRef.current = true;
            console.log('로컬 상태 변경 발생 -> 서버 전송:', newState);
            socket.emit('videoStateChange', newState);

            // 상태 업데이트 반영 (선택적: 서버 응답으로만 처리해도 됨)
            // setCurrentVideoState(prev => ({ ...prev, ...newState }));

            // 잠시 후 플래그 해제 (서버 응답 시간 고려)
            // 주의: 이 방식은 완벽하지 않을 수 있음. 더 정교한 동기화 로직 필요 가능성 있음.
             setTimeout(() => {
                 isLocalUpdateRef.current = false;
                 console.log('로컬 업데이트 플래그 해제');
             }, 500); // 0.5초 정도 여유
        }
    }, [socket]);

    return (
        <div className="App">
            <h1>Sync YouTube Player</h1>
            {errorMessage && <p style={{ color: 'red' }}>{errorMessage}</p>}

            {showUrlInput || !currentVideoState.videoId ? (
                <UrlInput onSubmit={handleUrlSubmit} />
            ) : (
                <>
                    {/* 영상 재생 중에도 URL 변경 가능하도록 입력창 유지 또는 별도 버튼 */}
                    <UrlInput onSubmit={handleUrlSubmit} />
                    <VideoPlayer
                        videoId={currentVideoState.videoId}
                        initialPlayerState={{
                            isPlaying: currentVideoState.isPlaying,
                            currentTime: lastServerTimeRef.current, // 마지막 서버 시간으로 초기화
                        }}
                        onStateChange={handlePlayerStateChange}
                        externalUpdate={currentVideoState} // 서버로부터 받은 최신 상태 전달
                    />
                 </>
            )}
        </div>
    );
}

export default App;