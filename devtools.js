// devtools.js

// 새 패널(탭)을 생성하는 핵심 명령어
chrome.devtools.panels.create(
    "NetRunner", // 탭에 표시될 이름 (간지나게 'NetRunner'로 해라)
    "icon.png",  // 탭 아이콘 경로 (선택 사항, 없으면 기본 아이콘 뜸)
    "panel.html",// 새 탭에 실제로 보여줄 HTML 파일
    function(panel) {
        // 패널 생성 후 콜백 (여기서는 딱히 할 거 없다)
        console.log("NetRunner 패널이 성공적으로 생성됐다 이기야!");
    }
);