import React, { useState, useEffect, useRef, useCallback } from 'react';
import io, { Socket } from 'socket.io-client';
import VideoPlayer from './components/VideoPlayer';
import UrlInput from './components/UrlInput';
import DateTimeWidget from './components/DateTimeWidget';
import WeatherWidget from './components/WeatherWidget';
import ServerStatusList from './components/ServerStatusList';
import './App.css';
import { FaExpand, FaCompress, FaSun, FaMoon } from 'react-icons/fa'; // 아이콘 imports

const SOCKET_SERVER_URL = process.env.REACT_APP_BACKEND_URL || 'http://localhost:4000';

// 공유 비디오 상태 타입
interface VideoState {
    videoId: string | null;
    isPlaying: boolean;
    currentTime: number;
    lastUpdateBy?: string | null; // Optional: 누가 마지막으로 업데이트했는지
}

// VideoPlayer의 onError prop 타입 정의 (선택적)
type PlayerErrorCallback = (errorCode: number) => void;

function App() {
    // --- 상태 변수 정의 ---
    const [socket, setSocket] = useState<Socket | null>(null);
    const [currentVideoState, setCurrentVideoState] = useState<VideoState>({
        videoId: null,
        isPlaying: false,
        currentTime: 0,
    });
    const [showInitialUrlInput, setShowInitialUrlInput] = useState<boolean>(true); // 초기 URL 입력 상태
    const [errorMessage, setErrorMessage] = useState<string>(''); // 에러 메시지 표시용
    const [theme, setTheme] = useState<'light' | 'dark'>(() => { // 다크 모드 상태
        const savedTheme = localStorage.getItem('theme');
        if (savedTheme === 'dark' || savedTheme === 'light') {
            return savedTheme;
        }
        if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
            return 'dark';
        }
        return 'light';
    });
    const [isFullscreen, setIsFullscreen] = useState<boolean>(false); // 전체 화면 상태

    // --- useEffect 훅 ---

    // Socket.IO 연결 및 이벤트 리스너 설정
    useEffect(() => {
        const newSocket = io(SOCKET_SERVER_URL);
        setSocket(newSocket);

        newSocket.on('connect', () => console.log('소켓 서버 연결됨:', newSocket.id));

        newSocket.on('initialState', (initialState: VideoState) => {
            console.log('[App] 초기 상태 수신:', initialState);
            setCurrentVideoState(initialState);
            setShowInitialUrlInput(false);
            setErrorMessage('');
        });

        newSocket.on('requestUrlInput', () => {
             console.log('[App] URL 입력 요청 수신');
             setShowInitialUrlInput(true);
             // 비디오 상태 초기화
             setCurrentVideoState({ videoId: null, isPlaying: false, currentTime: 0 });
             setErrorMessage('');
        });

        newSocket.on('videoChanged', (newState: VideoState) => {
             console.log('[App] 영상 변경됨:', newState);
             setCurrentVideoState(newState);
             setShowInitialUrlInput(false);
             setErrorMessage('');
        });

        newSocket.on('videoStateUpdate', (newState: { isPlaying: boolean; currentTime: number /*; lastUpdateBy?: string*/ }) => {
            console.log('[App] 상태 업데이트 수신:', newState);
            // 받은 상태를 VideoPlayer에 전달하기 위해 업데이트
            setCurrentVideoState(prevState => ({
                 ...prevState, // videoId는 유지
                 isPlaying: newState.isPlaying,
                 currentTime: newState.currentTime,
                 // lastUpdateBy: newState.lastUpdateBy // 필요 시 업데이트
            }));
        });

        newSocket.on('invalidUrl', (message: string) => setErrorMessage(message));
        newSocket.on('disconnect', () => console.log('소켓 서버 연결 끊김'));

        // 컴포넌트 언마운트 시 소켓 연결 해제
        return () => { newSocket.disconnect(); };
    }, []); // 마운트 시 한 번만 실행

    // 테마 변경 시 HTML 클래스 업데이트 및 localStorage 저장
    useEffect(() => {
        if (theme === 'dark') {
            document.documentElement.classList.add('dark-mode');
        } else {
            document.documentElement.classList.remove('dark-mode');
        }
        localStorage.setItem('theme', theme);
    }, [theme]);

    // 전체 화면 상태 변경 감지 및 상태 업데이트
    const handleFullscreenChange = useCallback(() => {
        setIsFullscreen(!!document.fullscreenElement ||
                        // @ts-ignore - 접두사 포함 확인
                        !!document.webkitFullscreenElement ||
                        // @ts-ignore
                        !!document.mozFullScreenElement ||
                        // @ts-ignore
                        !!document.msFullscreenElement);
    }, []);

    useEffect(() => {
        document.addEventListener('fullscreenchange', handleFullscreenChange);
        document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
        document.addEventListener('mozfullscreenchange', handleFullscreenChange);
        document.addEventListener('MSFullscreenChange', handleFullscreenChange);

        handleFullscreenChange(); // 초기 상태 확인

        return () => {
            document.removeEventListener('fullscreenchange', handleFullscreenChange);
            document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
            document.removeEventListener('mozfullscreenchange', handleFullscreenChange);
            document.removeEventListener('MSFullscreenChange', handleFullscreenChange);
        };
    }, [handleFullscreenChange]);


    // --- 콜백 함수들 ---

    // URL 입력 제출 처리 (UrlInput -> App -> Server)
    const handleUrlSubmit = useCallback((url: string) => {
        if (socket) {
            console.log('[App] 새 URL 전송:', url);
            socket.emit('changeVideo', url);
            setErrorMessage('');
        }
    }, [socket]);

    // 플레이어 상태 변경 알림 처리 (VideoPlayer -> App -> Server)
    const handlePlayerStateChange = useCallback((newState: { isPlaying: boolean; currentTime: number }) => {
        if (socket) {
            console.log('[App] 로컬 상태 변경 발생 -> 서버 전송:', newState);
            socket.emit('videoStateChange', newState);
        }
    }, [socket]);

    // 플레이어 에러 처리 (VideoPlayer -> App)
    const handlePlayerError = useCallback<PlayerErrorCallback>((errorCode) => {
         console.error(`[App] 플레이어 에러 발생: ${errorCode}`);
         // 필요 시 사용자에게 에러 메시지 표시 등의 후속 처리
    }, []);

    // 테마 토글
    const toggleTheme = () => {
        setTheme(prevTheme => (prevTheme === 'light' ? 'dark' : 'light'));
    };

    // 전체 화면 전환/해제
    const toggleFullScreen = async () => {
        const elem = document.documentElement;
        try {
            if (!isFullscreen) {
                if (elem.requestFullscreen) await elem.requestFullscreen();
                // @ts-ignore
                else if (elem.webkitRequestFullscreen) await elem.webkitRequestFullscreen();
                // @ts-ignore
                else if (elem.msRequestFullscreen) await elem.msRequestFullscreen();
            } else {
                if (document.exitFullscreen) await document.exitFullscreen();
                // @ts-ignore
                else if (document.webkitExitFullscreen) await document.webkitExitFullscreen();
                // @ts-ignore
                else if (document.msExitFullscreen) await document.msExitFullscreen();
            }
        } catch (err) {
             if (err instanceof Error) {
                console.error(`전체 화면 변경 오류: ${err.message} (${err.name})`);
             } else {
                console.error(`알 수 없는 전체 화면 변경 오류 발생:`, err);
             }
        }
    };


    // --- JSX 렌더링 ---
    return (
        <div className="App">
            {/* 상단 헤더 */}
            <header className="app-header">
                <DateTimeWidget />
                <div className="header-right">
                    <WeatherWidget />
                    {/* 테마 토글 버튼 */}
                    <button onClick={toggleTheme} className="theme-toggle-button" title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}>
                        {theme === 'light' ? <FaMoon /> : <FaSun />}
                    </button>
                    {/* 전체 화면 버튼 */}
                    <button onClick={toggleFullScreen} className="fullscreen-button" title={isFullscreen ? '전체 화면 종료' : '전체 화면 시작'}>
                        {isFullscreen ? <FaCompress /> : <FaExpand />}
                    </button>
                </div>
            </header>

            {/* 메인 콘텐츠 영역 */}
            <main className="app-main">
                {/* 왼쪽: 비디오 플레이어 및 URL 입력 */}
                <section className="video-section">
                    {currentVideoState.videoId ? (
                        <VideoPlayer
                            videoId={currentVideoState.videoId}
                            initialPlayerState={{ // videoId 변경 시 초기 상태
                                isPlaying: currentVideoState.isPlaying,
                                currentTime: currentVideoState.currentTime,
                            }}
                            externalUpdate={{ // 서버로부터 받은 최신 상태
                                isPlaying: currentVideoState.isPlaying,
                                currentTime: currentVideoState.currentTime,
                            }}
                            onStateChange={handlePlayerStateChange} // 상태 변경 알림
                            onError={handlePlayerError} // 에러 처리
                        />
                    ) : (
                        // 비디오 ID 없을 때 안내 메시지
                        showInitialUrlInput ? <p>공유할 유튜브 영상 URL을 입력하세요.</p> : <p>플레이어 로딩 중...</p>
                    )}
                    {/* URL 입력 컴포넌트 */}
                    <UrlInput
                        onSubmit={handleUrlSubmit}
                        // VideoPlayer가 있을 때만 초기 URL 표시 (선택적)
                        initialUrl={currentVideoState.videoId ? `https://www.youtube.com/watch?v=rUGMu28xaHg{currentVideoState.videoId}` : ''}
                    />
                    {/* 에러 메시지 표시 */}
                    {errorMessage && <p style={{ color: 'red', marginTop: '10px' }}>{errorMessage}</p>}
                 </section>

                {/* 오른쪽: 서버 상태 */}
                <aside className="status-section">
                    <ServerStatusList />
                </aside>
            </main>
        </div>
    );
}

export default App;