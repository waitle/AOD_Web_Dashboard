import React, { useEffect, useRef, useCallback, useMemo } from 'react'; // useMemo 추가
import YouTube, { YouTubeProps, YouTubePlayer, YouTubeEvent } from 'react-youtube';
import { debounce } from 'lodash'; // lodash debounce import

// App.tsx에서 전달받는 타입 정의 (onError 포함 유지)
interface VideoPlayerProps {
    videoId: string;
    initialPlayerState: { isPlaying: boolean; currentTime: number };
    onStateChange: (newState: { isPlaying: boolean; currentTime: number }) => void; // App으로 상태 변경 알림용
    externalUpdate: { isPlaying: boolean; currentTime: number }; // 서버로부터 받은 최신 상태
    onError?: (errorCode: number) => void;
}

const SYNC_THRESHOLD_SECONDS = 2; // 시간 동기화 허용 오차 (초)
const DEBOUNCE_WAIT = 500; // 탐색 이벤트 디바운스 시간 (ms)

function VideoPlayer({ videoId, initialPlayerState, onStateChange, externalUpdate, onError }: VideoPlayerProps) {
    const playerRef = useRef<YouTubePlayer | null>(null);
    const internalUpdateRef = useRef<boolean>(false); // 로컬 UI 조작으로 인한 업데이트인지 구분
    const lastSeekTimeRef = useRef<number>(0); // 마지막 탐색(seek) 시간 기록

    // 서버로 상태 변경 알림 함수 (App.tsx의 handlePlayerStateChange 호출)
    const notifyStateChange = useCallback((isPlaying: boolean, currentTime: number) => {
        onStateChange({ isPlaying, currentTime });
    }, [onStateChange]);

    // 탐색(seek) 상태 변경 알림 함수 (디바운스 적용)
    const debouncedSeekNotify = useMemo(
        () =>
            debounce((currentTime: number) => {
                console.log(`[Debounced] 탐색 완료 -> 서버 전송: ${currentTime.toFixed(2)}`);
                // 탐색 시에는 isPlaying 상태는 현재 플레이어 상태를 따르거나, false로 보낼 수 있음
                const currentIsPlaying = playerRef.current?.getPlayerState() === YouTube.PlayerState.PLAYING;
                notifyStateChange(currentIsPlaying, currentTime);
                lastSeekTimeRef.current = currentTime; // 마지막 탐색 시간 기록
            }, DEBOUNCE_WAIT),
        [notifyStateChange] // notifyStateChange 함수가 변경될 때만 debounce 함수 재생성
    );

    // 플레이어 준비 완료 시
    const onReady: YouTubeProps['onReady'] = useCallback((event: YouTubeEvent) => {
        playerRef.current = event.target;
        console.log('플레이어 준비됨, 초기 상태:', initialPlayerState);
        // seekToTime(initialPlayerState.currentTime); // 초기 seek는 externalUpdate useEffect에서 처리
        // if (initialPlayerState.isPlaying) {
        //     playVideo(); // 초기 재생도 externalUpdate useEffect에서 처리
        // }
        // 화질 제안 (선택적)
        // const availableQualities = playerRef.current?.getAvailableQualityLevels();
        // if (availableQualities?.includes('medium')) {
        //     playerRef.current?.setPlaybackQuality('medium');
        // }
    }, [initialPlayerState]); // initialPlayerState는 사실상 초기 렌더링 시에만 의미 있음

    const playVideo = () => {
        playerRef.current?.playVideo();
    };

    const pauseVideo = () => {
        playerRef.current?.pauseVideo();
    };

    const seekToTime = useCallback((time: number, forceSync: boolean = false) => {
        if (!playerRef.current) return;
        const player = playerRef.current;
        const localTime = player.getCurrentTime() || 0;
        const diff = Math.abs(localTime - time);

        // 강제 동기화거나 오차가 임계값보다 클 때만 seek 실행
        if (forceSync || diff > SYNC_THRESHOLD_SECONDS) {
            console.log(`[Sync] 시간 동기화 실행: local=${localTime.toFixed(2)}, server=${time.toFixed(2)}, diff=${diff.toFixed(2)}`);
            internalUpdateRef.current = true; // seekTo로 인한 stateChange 이벤트 무시용 플래그
            player.seekTo(time, true); // allowSeekAhead = true
            // 플래그 해제 타이밍 중요: seekTo 완료 후 해제해야 함 (정확한 시점 파악 어려움)
            // 임시로 setTimeout 사용 또는 onStateChange에서 버퍼링/재생 상태 변경 시 해제 고려
            setTimeout(() => { internalUpdateRef.current = false; }, 100); // 짧은 시간 후 해제 (불완전할 수 있음)
        } else {
             // console.log(`[Sync] 시간 오차 허용 범위 내: diff=${diff.toFixed(2)}`);
        }
    }, []); // 종속성 없음

    // 플레이어 상태 변경 시 호출될 콜백
    const handlePlayerStateChange: YouTubeProps['onStateChange'] = useCallback(async (event: YouTubeEvent<number>) => {
        if (!playerRef.current || internalUpdateRef.current) {
            if (internalUpdateRef.current) console.log("[Event] 내부 업데이트로 인한 상태 변경, 처리 무시");
            // internalUpdateRef.current = false; // 여기서 해제하면 seek 직후 이벤트 처리될 수 있음
            return;
        }

        const player = playerRef.current;
        const playerState = event.data;
        const currentTime = await player.getCurrentTime();
        const isPlaying = playerState === YouTube.PlayerState.PLAYING;
        const isPaused = playerState === YouTube.PlayerState.PAUSED;
        const isBuffering = playerState === YouTube.PlayerState.BUFFERING;
        const hasEnded = playerState === YouTube.PlayerState.ENDED;

        console.log(`[Event] 플레이어 상태 변경 감지: state=${playerState}, time=${currentTime.toFixed(2)}`);

        // 탐색(Seek) 감지 및 디바운스 처리
        // PAUSED 상태 변경 시, 마지막 기록된 탐색 시간과 현재 시간이 다르면 탐색으로 간주
        if (isPaused && Math.abs(currentTime - lastSeekTimeRef.current) > 0.1) {
             console.log(`[Event] 탐색 감지 (Paused), 디바운스 호출: ${currentTime.toFixed(2)}`);
             debouncedSeekNotify(currentTime);
        }
        // 재생/일시정지/종료 상태는 즉시 서버로 알림
        else if (isPlaying || isPaused || hasEnded) {
             console.log(`[Event] 재생/일시정지/종료 상태 변경 -> 서버 전송: isPlaying=${isPlaying}, time=${currentTime.toFixed(2)}`);
             notifyStateChange(isPlaying, currentTime);
             if (isPaused) lastSeekTimeRef.current = currentTime; // 일시정지 시 탐색 기준 시간 업데이트
        }

        // 버퍼링 상태 등 다른 상태는 무시하거나 필요시 처리

    }, [notifyStateChange, debouncedSeekNotify]); // 콜백 함수들 의존성 추가

    // 서버로부터 받은 외부 상태 업데이트 처리
    useEffect(() => {
        if (!playerRef.current) return;
        console.log('[Sync] 외부 상태 업데이트 적용 시도:', externalUpdate);

        const player = playerRef.current;
        const currentLocalIsPlaying = player.getPlayerState() === YouTube.PlayerState.PLAYING;

        // 재생/일시정지 상태 동기화 (항상 서버 상태 우선)
        if (externalUpdate.isPlaying !== currentLocalIsPlaying) {
            console.log(`[Sync] 재생 상태 동기화 실행: local=${currentLocalIsPlaying}, server=${externalUpdate.isPlaying}`);
            internalUpdateRef.current = true; // 상태 변경으로 인한 이벤트 무시용
            if (externalUpdate.isPlaying) {
                playVideo();
            } else {
                pauseVideo();
            }
            // 플래그 해제 (주의 필요)
            setTimeout(() => { internalUpdateRef.current = false; }, 100);
        }

        // 시간 동기화 (조건부 실행 - seekToTime 함수 내부에서 처리)
        // videoId 변경 시에는 강제 동기화 필요할 수 있음 -> onReady 또는 videoId useEffect에서 처리
        seekToTime(externalUpdate.currentTime);

    }, [externalUpdate, seekToTime]); // externalUpdate 객체 변경 시 실행

    // videoId 변경 시 처리
    useEffect(() => {
        if (playerRef.current && videoId) {
            console.log(`[Effect] 비디오 ID 변경됨 -> 로드: ${videoId}, 시간: ${initialPlayerState.currentTime}`);
             internalUpdateRef.current = true; // 로드 시 발생하는 이벤트 무시용
             // videoId 변경 시에는 서버의 초기 시간으로 강제 seek 필요
             playerRef.current.loadVideoById(videoId, initialPlayerState.currentTime);
             // 초기 재생 상태 적용도 필요
             if (initialPlayerState.isPlaying) {
                 // playVideo(); // playVideo는 onReady 이후에 호출하는 것이 안정적일 수 있음
                 // 대신, externalUpdate useEffect가 초기 상태를 반영하도록 함
             }
             const timer = setTimeout(() => { internalUpdateRef.current = false; }, 500);
             return () => clearTimeout(timer);
        }
    }, [videoId, initialPlayerState]); // videoId 또는 초기 상태 변경 시 실행


    // onError 핸들러
    const handlePlayerError: YouTubeProps['onError'] = useCallback((event: YouTubeEvent<number>) => {
        const errorCode = event.data;
        console.error(`Youtubeer Error: Code ${errorCode}`);
        if (onError) {
            onError(errorCode);
        }
    }, [onError]);

    const opts: YouTubeProps['opts'] = {
        height: '390', // 기본값 또는 원하는 크기로 설정
        width: '640',  // 기본값 또는 원하는 크기로 설정
        playerVars: {
            // https://developers.google.com/youtube/player_parameters
            autoplay: 0, // 자동 재생 비활성화
            controls: 1, // 컨트롤 표시
            rel: 0, // 관련 동영상 표시 안함
            modestbranding: 1, // 로고 작게
            origin: window.location.origin, // origin 설정 (필요시 유지)
            // 여기에 다른 필요한 playerVars 추가 가능
        },
    };

    return (
         <div style={{}}>
            <YouTube
                key={videoId}
                videoId={videoId}
                opts={opts}
                onReady={onReady}
                onStateChange={handlePlayerStateChange}
                onError={handlePlayerError}
            />
        </div>
    );
}

// videoId 변경 시 useEffect 의존성 배열 업데이트 반영
export default React.memo(VideoPlayer, (prevProps, nextProps) => {
    // videoId나 externalUpdate 객체 자체가 변경되었을 때만 리렌더링하도록 최적화 (선택적)
    return prevProps.videoId === nextProps.videoId &&
           prevProps.externalUpdate === nextProps.externalUpdate;
});