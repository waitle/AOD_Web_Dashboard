import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css'; // 전역 CSS 파일 (없거나 다른 이름이라면 경로 수정 필요)
import App from './App'; // 메인 앱 컴포넌트 import
// import reportWebVitals from './reportWebVitals'; // 웹 성능 측정용 (선택적)

// public/index.html 파일에 있는 'root' ID를 가진 div 요소를 찾습니다.
const rootElement = document.getElementById('root');

// root 요소가 HTML에 존재하는지 확인합니다.
if (!rootElement) {
  throw new Error("Failed to find the root element. Make sure 'root' exists in your public/index.html.");
}

// React 18의 createRoot API를 사용하여 root를 생성합니다.
const root = ReactDOM.createRoot(rootElement);

// 생성된 root에 메인 App 컴포넌트를 렌더링합니다.
// React.StrictMode는 개발 중에 잠재적인 문제를 잡는 데 도움을 줍니다.
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// 웹 바이탈(성능 지표) 측정을 시작하려면 아래 함수를 호출할 수 있습니다.
// 예: reportWebVitals(console.log);
// 자세한 정보: https://bit.ly/CRA-vitals
// reportWebVitals();