import React, { useState, useEffect } from 'react';
import { FaCircle } from 'react-icons/fa';

// 변경된 서버 상태 타입 정의
interface ServerStatus {
    name: string;
    url: string;
    status: 'online' | 'offline' | 'warning';
    statusCode?: number;
    error?: string;
}

// 상태에 따른 색상 반환 함수
const getStatusColor = (status: ServerStatus['status']): string => {
    switch (status) {
        case 'online':
            return 'green'; // 정상
        case 'offline':
            return 'red';   // 다운
        case 'warning':
            return 'orange'; // 장애/경고 (또는 'yellow')
        default:
            return 'grey';  // 알 수 없음
    }
};

function ServerStatusList() {
    const [servers, setServers] = useState<ServerStatus[]>([]);
    const [error, setError] = useState<string | null>(null);
    const backendUrl = process.env.REACT_APP_BACKEND_URL || 'http://localhost:4000';

    const fetchServerStatus = async () => {
        try {
            const response = await fetch(`${backendUrl}/api/server-status`);
            if (!response.ok) {
                throw new Error(`서버 상태 로딩 실패 (상태: ${response.status})`);
            }
            // 변경된 타입으로 데이터 받기
            const data: ServerStatus[] = await response.json();
            setServers(data);
            setError(null);
        } catch (err) {
            console.error('서버 상태 로딩 오류:', err);
            setError(err instanceof Error ? err.message : '알 수 없는 오류 발생');
        }
    };

    useEffect(() => {
        fetchServerStatus(); // 최초 로딩
        const intervalId = setInterval(fetchServerStatus, 5 * 60 * 1000); // 5분마다 업데이트
        return () => clearInterval(intervalId);
    }, [backendUrl]);

    const getTooltipText = (server: ServerStatus): string => {
        // 툴팁에 이름과 URL 모두 표시
        let text = `Name: ${server.name}\nURL: ${server.url}\nStatus: ${server.status}`;
        if (server.statusCode) text += ` (Code: ${server.statusCode})`;
        if (server.error) text += `\nError: ${server.error}`;
        return text;
    }

    return (
        <div className="server-status-list">
            <h3>서버 상태</h3>
            {error && <p style={{ color: 'red', fontSize: '0.9em' }}>{error}</p>}
            {servers.length > 0 ? (
                <ul>
                    {servers.map((server) => (
                        // key를 이름으로 사용 (이름이 고유하다고 가정) 또는 조합키 사용
                        <li key={server.name} title={getTooltipText(server)}>
                            <FaCircle
                                color={getStatusColor(server.status)}
                                size={12}
                                style={{ marginRight: '8px', verticalAlign: 'middle' }}
                            />
                            {/* 서버 이름 표시 */}
                            <span>{server.name}</span>
                            {server.status === 'warning' && server.statusCode && (
                                <span style={{ fontSize: '0.8em', marginLeft: '5px', color: 'orange' }}>
                                    ({server.statusCode})
                                </span>
                            )}
                        </li>
                    ))}
                </ul>
            ) : (
                !error && <p>서버 목록 로딩 중 또는 없음...</p>
            )}
        </div>
    );
}

export default ServerStatusList;