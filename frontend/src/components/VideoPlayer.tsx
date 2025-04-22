import React, { useEffect, useRef, useCallback } from 'react';
// YouTubeEvent 타입을 import 목록에 추가합니다.
import YouTube, { YouTubeProps, YouTubePlayer, YouTubeEvent } from 'react-youtube';

interface VideoPlayerProps {
    videoId: string;
    initialPlayerState: { isPlaying: boolean; currentTime: number };
    onStateChange: (newState: { isPlaying: boolean; currentTime: number }) => void;
    externalUpdate: { videoId: string | null, isPlaying: boolean; currentTime: number };
}

function VideoPlayer({ videoId, initialPlayerState, onStateChange, externalUpdate }: VideoPlayerProps) {
    const playerRef = useRef<YouTubePlayer | null>(null);
    const internalUpdateRef = useRef<boolean>(false);

    const onReady: YouTubeProps['onReady'] = (event) => {
        playerRef.current = event.target;
        console.log('플레이어 준비됨, 초기 상태 설정 시도:', initialPlayerState);
        seekToTime(initialPlayerState.currentTime);
        if (initialPlayerState.isPlaying) {
            playVideo();
        }
    };

    const playVideo = () => {
        playerRef.current?.playVideo();
    };

    const pauseVideo = () => {
        playerRef.current?.pauseVideo();
    };

    const seekToTime = (time: number) => {
         const currentTime = playerRef.current?.getCurrentTime() || 0;
         if (Math.abs(currentTime - time) > 1.5) {
             console.log(`시간 이동: ${time.toFixed(2)}`);
             playerRef.current?.seekTo(time, true);
         }
    };

    // event 파라미터에 YouTubeEvent<number> 타입을 명시적으로 지정합니다.
    const handlePlayerStateChange: YouTubeProps['onStateChange'] = useCallback(async (event: YouTubeEvent<number>) => {
        if (!playerRef.current || internalUpdateRef.current) {
            if (internalUpdateRef.current) console.log("외부 업데이트로 인한 상태 변경, 이벤트 무시");
             return;
        }

        // 이제 event.data는 number 타입으로 안전하게 사용 가능합니다.
        const playerState = event.data;
        const currentTime = await playerRef.current.getCurrentTime();

        let isPlaying = false;
        if (playerState === YouTube.PlayerState.PLAYING) {
            isPlaying = true;
        } else if (playerState === YouTube.PlayerState.PAUSED) {
            isPlaying = false;
        } else if (playerState === YouTube.PlayerState.ENDED) {
             isPlaying = false;
        } else {
             return;
        }

        console.log(`로컬 플레이어 상태 변경 감지 -> App으로 전파: isPlaying=${isPlaying}, currentTime=${currentTime.toFixed(2)}`);
        onStateChange({ isPlaying, currentTime });

    }, [onStateChange]);


    // 외부 상태 업데이트 처리 useEffect (내용 동일)
    useEffect(() => {
        // ... 이전 코드와 동일 ...
        if (!playerRef.current) return;

        console.log('외부 업데이트 수신:', externalUpdate);
        internalUpdateRef.current = true;
        const currentPlayerTime = playerRef.current.getCurrentTime() || 0;
        const currentIsPlaying = playerRef.current.getPlayerState() === YouTube.PlayerState.PLAYING;

        if (externalUpdate.isPlaying !== currentIsPlaying) {
             console.log(`외부 업데이트: 재생 상태 변경 ${currentIsPlaying} -> ${externalUpdate.isPlaying}`);
            if (externalUpdate.isPlaying) {
                playVideo();
            } else {
                pauseVideo();
            }
        }
         seekToTime(externalUpdate.currentTime);

        const timer = setTimeout(() => {
            internalUpdateRef.current = false;
            console.log("Internal update ref 해제");
        }, 300);
         return () => clearTimeout(timer);

    }, [externalUpdate]);

    // videoId 변경 처리 useEffect (내용 동일)
     useEffect(() => {
        // ... 이전 코드와 동일 ...
         if (playerRef.current && videoId) {
             console.log(`비디오 ID 변경됨 -> 플레이어 로드: ${videoId}`);
              internalUpdateRef.current = true;
              playerRef.current.loadVideoById(videoId, externalUpdate.currentTime);
              const timer = setTimeout(() => {
                  internalUpdateRef.current = false;
              }, 500);
              return () => clearTimeout(timer);
         }
     }, [videoId, externalUpdate.currentTime, externalUpdate.isPlaying]); // externalUpdate 의존성 추가


    const opts: YouTubeProps['opts'] = {
        height: '390',
        width: '640',
        playerVars: {
            autoplay: 0,
            controls: 1,
            rel: 0,
            modestbranding: 1,
        },
    };

    return (
         <div style={{ marginTop: '20px' }}>
            <YouTube
                videoId={videoId}
                opts={opts}
                onReady={onReady}
                onStateChange={handlePlayerStateChange}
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