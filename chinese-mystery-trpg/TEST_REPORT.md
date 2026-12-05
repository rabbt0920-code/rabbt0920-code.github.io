# 異聞錄 v0.4.0｜測試報告

## 自動化測試
- 執行環境：Node.js 22.16.0
- 指令：`npm test`
- 結果：**15 項通過、0 項失敗**

新增角色建立測試：
1. 四種職業建議屬性配置各自恰好使用 27 點。
2. 有效角色建造必須精確分配 27 屬性點與 4 技能點。
3. 未分配完點數時拒絕建立角色。
4. 角色建立正確套用職業基礎技能、初始裝備、HP／SAN 與點數紀錄。
5. 新角色的點數分配紀錄在存檔正規化後保留。

## 靜態檢查
- `client/js/app.js`：Node.js 語法檢查通過。
- `client/js/core/character-creation.js`：Node.js 語法檢查通過。
- 專案內 JSON 檔案：全部成功解析。

## 瀏覽器互動冒煙測試
- 使用 Headless Chromium 載入實際 HTML、CSS、JavaScript。
- 以專案內實際 JSON 檔案模擬資料載入，並以記憶體儲存替代瀏覽器 localStorage（測試文件在 about:blank 環境，無法取得正式 origin 儲存權限）。
- 已驗證：開啟建角介面、姓名輸入即時驗證、技能點數分配、建立按鈕狀態、建立角色、角色卡呈現、存檔資料寫入。
- 測試角色：沈硯／遊方術士；HP 12、SAN 12。
- 結果：**通過，0 項 JavaScript console error**。

## 尚待一般桌面環境確認
此執行環境的 Chromium 對本機 HTTP 位址回報 `ERR_BLOCKED_BY_ADMINISTRATOR`，因此瀏覽器冒煙測試使用本地資料模擬與記憶體儲存。實際使用者環境仍建議依 README 啟動 HTTP 伺服器，確認真實 JSON fetch、localStorage 持久化，以及桌面／手機寬度的排版。

## 測試範圍說明
通過的 15 項單元測試與瀏覽器冒煙測試涵蓋核心函式、資料結構、建角流程與基本介面互動；不代表多人 WebSocket 連線、跨裝置同步或線上骰子公平性已實作。這些仍屬後續 Phase 3。
