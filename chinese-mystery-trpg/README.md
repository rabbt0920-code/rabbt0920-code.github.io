# 異聞錄｜中式懸疑 HTML5 TRPG

**目前版本：v0.4.0（Phase 2 角色建立系統）**

中式懸疑題材的 HTML5 TRPG，定位為單人電子跑團與多人線上跑團共用的遊戲核心。遊玩方式採混合式：敘事劇情、場景探索地圖、戰棋遭遇戰。

## 執行方式

本專案使用 `fetch()` 載入 JSON 劇本、技能、職業、物品、地圖及遭遇資料，因此請透過本機 HTTP 伺服器啟動，不建議直接雙擊 `index.html`。

### 方法一：Python

```bash
python -m http.server 8000
```

接著在瀏覽器開啟：`http://localhost:8000`

### 方法二：npm

```bash
npm run serve
```

## 執行測試

專案不需要安裝第三方套件。需要 Node.js 18 或更新版本：

```bash
npm test
```

## v0.3.0–v0.4.0 已完成

- 把 D20、規則、角色、Campaign、劇情引擎拆成獨立核心模組。
- 六大屬性：力量 STR、敏捷 DEX、體質 CON、智力 INT、靈感 INS、魅力 CHA。
- 技能熟練 Rank 0–3：+0、+2、+4、+6。
- 優勢／劣勢判定及傷害骰公式。
- 理智 SAN 邊界控制；SAN 歸零附加「理智崩潰」狀態。
- 四種初始職業模板：遊方術士、巡夜捕快、行腳郎中、落魄書生。
- 職業模板＋自由培養角色建立流程：27 點屬性購點、4 點自由技能點、職業基礎技能與職業初始裝備。
- 建角即時驗證、職業建議屬性配置、HP／SAN 預覽與角色背景欄位。
- 物品分類、裝備槽、武器攻擊加值、防具防禦加值、消耗品。
- 劇情場景與成功／失敗分支改由 JSON 驅動。
- 技能、職業、物品、探索地圖與戰鬥遭遇資料改由 JSON 載入。
- Campaign 存檔 schema v3，以及 v0.2 舊存檔遷移。
- Node.js 自動化核心測試。

## 專案結構

```text
chinese-mystery-trpg/
├── index.html
├── package.json
├── DEVELOPMENT_SPEC.md
├── CHANGELOG.md
├── TEST_REPORT.md
├── client/
│   ├── css/main.css
│   └── js/
│       ├── app.js
│       └── core/
│           ├── dice.js
│           ├── rules.js
│           ├── character.js
│           ├── character-creation.js
│           ├── campaign.js
│           └── story-engine.js
├── data/
│   ├── campaigns/
│   ├── catalogs/
│   │   ├── character-creation.json
│   │   ├── occupations.json
│   │   ├── skills.json
│   │   └── items.json
│   ├── maps/
│   └── encounters/
└── tests/core.test.cjs
```

## v0.4.0 角色建立規則

- **屬性點數：** 六項屬性皆從 8 起始，分配 27 點購點；建立時最低 8、最高 15。成本依序為 8:0、9:1、10:2、11:3、12:4、13:5、14:7、15:9。
- **職業基礎：** 職業提供基礎技能熟練與初始裝備，不會鎖定角色屬性。
- **自由技能點：** 另有 4 點技能點，每提高一個 Rank 花費 1 點；建立時最高 Rank 2（專精）。
- **生命 HP：** `max(6, 10 + CON 修正 × 2)`。
- **理智 SAN：** `max(6, 10 + INS 修正)`。
- **初始裝備：** 由職業資料自動放入行囊，武器與防具同時配置至對應裝備欄。止血散初始數量為 2。
- 各職業提供一組正好花費 27 點的建議屬性配置，玩家仍可自行修改。

## 尚未完成

- 真正多人房間、伺服器驗證、WebSocket 狀態同步與斷線重連。
- 完整先攻順序、多玩家回合與多敵人 AI。
- 地圖編輯器、視線、戰爭迷霧與 GM 隱藏資訊。
- SAN 歸零後的長期創傷與恢復細則（待規則定案）。
- 劇本編輯器、AI 系統主持人、帳號與雲端存檔。

## 技術注意

目前是純前端原型。擲骰仍在瀏覽器端產生，不能用於有公平性要求的正式線上遊戲；多人版應由伺服器產生及記錄骰值，並由伺服器驗證所有行動與狀態變更。
