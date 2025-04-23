import React, { useState, FormEvent } from 'react';
import { FaLink, FaTimes } from 'react-icons/fa'; // 아이콘 import

interface UrlInputProps {
    onSubmit: (url: string) => void;
    initialUrl?: string; // 초기 URL 표시용 (선택적)
}

function UrlInput({ onSubmit, initialUrl = '' }: UrlInputProps) {
    const [url, setUrl] = useState<string>(initialUrl);

    const handleSubmit = (e: FormEvent) => {
        e.preventDefault();
        if (url.trim()) {
            onSubmit(url);
        }
    };

    const handleClear = () => {
        setUrl('');
        // 필요하다면 onSubmit('') 호출하여 서버에도 빈 값 전송
    };

    return (
        // form 태그는 필요하다면 유지
        <div className="url-input-container">
            <span className="url-input-icon"><FaLink /></span>
            <input
                type="text"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="유튜브 영상 URL 입력"
                className="url-input-field"
                onKeyDown={(e) => e.key === 'Enter' && handleSubmit(e)} // 엔터키로도 제출 가능
            />
            {/* URL 입력 시에만 지우기 버튼 표시 */}
            {url && (
                <button type="button" onClick={handleClear} className="url-input-clear-button">
                    <FaTimes />
                </button>
            )}
             {/* 제출 버튼이 필요하다면 별도 추가 */}
             {/* <button type="submit" onClick={handleSubmit}>변경</button> */}
        </div>
    );
}

export default UrlInput;