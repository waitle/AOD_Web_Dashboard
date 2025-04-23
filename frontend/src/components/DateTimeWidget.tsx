import React, { useState, useEffect } from 'react';

function DateTimeWidget() {
    const [currentTime, setCurrentTime] = useState(new Date());

    useEffect(() => {
        const timerId = setInterval(() => {
            setCurrentTime(new Date());
        }, 1000); // 1초마다 업데이트

        return () => clearInterval(timerId); // 컴포넌트 언마운트 시 타이머 제거
    }, []);

    const formattedDate = currentTime.toLocaleDateString('ko-KR', {
        // year: 'numeric',
        month: 'long',
        day: 'numeric',
        weekday: 'long', // 요일 추가
    });
    const formattedTime = currentTime.toLocaleTimeString('ko-KR', {
        hour: '2-digit',
        minute: '2-digit',
        // second: '2-digit', // 초는 필요시 추가
        hour12: false, // 24시간 표기
    });

    return (
        <div className="date-time-widget">
            <span>{formattedDate}</span>
            <span style={{ marginLeft: '10px' }}>{formattedTime}</span>
        </div>
    );
}

export default DateTimeWidget;