import React, { useState, FormEvent } from 'react';

interface UrlInputProps {
    onSubmit: (url: string) => void;
}

function UrlInput({ onSubmit }: UrlInputProps) {
    const [url, setUrl] = useState<string>('');

    const handleSubmit = (e: FormEvent) => {
        e.preventDefault();
        if (url.trim()) {
            onSubmit(url);
            // setUrl(''); // 입력 후 필드 비우기 (선택적)
        }
    };

    return (
        <form onSubmit={handleSubmit} style={{ margin: '20px 0' }}>
            <input
                type="text"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="유튜브 영상 URL 입력"
                style={{ width: '300px', padding: '10px', marginRight: '10px' }}
            />
            <button type="submit" style={{ padding: '10px 15px' }}>
                영상 공유/변경
            </button>
        </form>
    );
}

export default UrlInput;