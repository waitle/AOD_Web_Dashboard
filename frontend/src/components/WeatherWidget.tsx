import React, { useState, useEffect } from 'react';
import { WiDaySunny, WiCloudy, WiRain, WiSnow, WiFog, WiThunderstorm, WiNa } from 'react-icons/wi';

interface WeatherData {
    temp: number;
    description: string;
    icon: string;
    location: string;
}

// OpenWeatherMap 아이콘 코드와 매핑될 아이콘 컴포넌트 (react-icons 사용 예시)
// 실제 아이콘은 원하는 라이브러리나 SVG로 대체 가능

const WeatherIcon = ({ iconCode }: { iconCode: string }) => {
    const code = iconCode.slice(0, -1); // 마지막 문자(n/d) 제거
    switch (code) {
        case '01': return <WiDaySunny size={24} />; // 맑음 (낮 기준, 필요시 밤 아이콘 분기)
        case '02': case '03': case '04': return <WiCloudy size={24} />; // 구름
        case '09': case '10': return <WiRain size={24} />; // 비
        case '11': return <WiThunderstorm size={24} />; // 천둥번개
        case '13': return <WiSnow size={24} />; // 눈
        case '50': return <WiFog size={24} />; // 안개
        default: return <WiNa size={24} />; // 정보 없음
    }
};


function WeatherWidget() {
    const [weather, setWeather] = useState<WeatherData | null>(null);
    const [error, setError] = useState<string | null>(null);
    const backendUrl = process.env.REACT_APP_BACKEND_URL || 'http://localhost:4000';

    const fetchWeather = async () => {
        try {
            const response = await fetch(`${backendUrl}/api/weather`);
            if (!response.ok) {
                 const errorData = await response.json();
                 throw new Error(errorData.message || `날씨 정보 로딩 실패 (상태: ${response.status})`);
            }
            const data: WeatherData = await response.json();
            setWeather(data);
            setError(null); // 성공 시 에러 초기화
        } catch (err) {
            console.error('날씨 정보 로딩 오류:', err);
            setError(err instanceof Error ? err.message : '알 수 없는 오류 발생');
            setWeather(null); // 에러 발생 시 날씨 정보 초기화
        }
    };

    useEffect(() => {
        fetchWeather(); // 최초 로딩
        const intervalId = setInterval(fetchWeather, 60 * 1 * 1000); // 1분마다 업데이트

        return () => clearInterval(intervalId); // 언마운트 시 인터벌 제거
    }, [backendUrl]); // backendUrl 변경 시 effect 재실행 (보통 불필요)

    return (
        <div className="weather-widget">
            {error && <span style={{ color: 'red', fontSize: '0.9em' }}>{error}</span>}
            {weather ? (
                <>
                    {/* <span>{weather.location}</span> */}
                    <span style={{ margin: '0 5px' }}><WeatherIcon iconCode={weather.icon} /></span>
                    <span>{weather.description}</span>
                    <span style={{ marginLeft: '5px' }}>{Math.round(weather.temp)}°C</span>
                </>
            ) : (
                !error && <span>날씨 로딩 중...</span>
            )}
        </div>
    );
}

export default WeatherWidget;