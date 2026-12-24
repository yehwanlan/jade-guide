# 翡翠種水色・互動圖鑑

用路徑追蹤（WebGL2）即時模擬翡翠的「種、水、色」與不同燈光下的樣貌。光線會真的折射進玉石、在晶粒間散射、被顏色吸收、碰到裂面反射，再從另一側出來；畫面靜止時會持續累積取樣，越來越細緻。

## 功能

- **種水**：豆種（粗／細）、糯種、冰糯、冰種、高冰、玻璃種預設，加上「種、水、棉」三條滑桿
- **色**：無色、晴水、蘋果綠、陽綠、帝王綠、油青、飄花、紫羅蘭、黃翡、紅翡、墨翠，並以「濃、陽、正、勻、色佔比」五條滑桿微調
- **光線**：自然光、弱光、強光打燈（拖曳手電筒看光暈擴散）、店舖暖光，可調光線強度
- **其他**：蛋面／手鐲／平安扣三種形狀；白紙文字（透字測試）／白紙／黑絨布／木桌四種底；石紋與裂；拖曳可轉動玉石或移動光源，可放大到 4 倍
- 圖文說明：種、水（分水與透光深度）、色（四字訣與常見顏色）、打燈、瑕疵與 A/B/C 貨、速查表

## 檔案

| 檔案 | 用途 |
| --- | --- |
| `index.html` | 頁面內容與樣式 |
| `js/jade-tracer.js` | 路徑追蹤器：形狀、介質、燈光、裂與石紋 |
| `js/backdrops.js` | 襯底材質 |
| `js/presets.js` | 種水與顏色的預設值 |
| `js/app.js` | 介面與判讀文字 |
| `img/` | 圖鑑用的預先算好的圖片（都是模擬器產生的，不是實物照片） |
| `tools/` | 重新產生 `img/` 的小工具，網站本身用不到 |

需要支援 WebGL2 的瀏覽器（近年的 Chrome、Edge、Safari、Firefox 皆可）；不支援時會改顯示預先算好的圖片。較慢的裝置會自動降低解析度。

改了模擬器之後要更新圖片：執行 `python tools/serve.py`，開 `http://localhost:8765/tools/render.html`，在瀏覽器主控台輸入 `renderAll()`。

不需要任何建置工具或外部程式庫；唯一的外部資源是 Google Fonts 的 Noto Serif TC（載入失敗時會自動改用系統字型）。

## 部署到 GitHub Pages

### 方法一：網頁介面

1. 在 GitHub 建立新的 repository（例如 `jade-guide`），設為 Public。
2. 上傳 `index.html`、`js/`、`img/`（和這份 `README.md`）到 `main` 分支，保留資料夾結構。
3. 進入 **Settings → Pages**，Source 選 **Deploy from a branch**，Branch 選 `main`、資料夾選 `/ (root)`，按 Save。
4. 約一分鐘後，網址會是 `https://<你的帳號>.github.io/jade-guide/`。

### 方法二：指令列（需安裝 git 與 GitHub CLI）

```bash
git init
git add index.html js img README.md
git commit -m "翡翠種水色互動圖鑑"
gh repo create jade-guide --public --source=. --push
gh api -X POST repos/{owner}/jade-guide/pages -f "source[branch]=main" -f "source[path]=/"
```

## 說明

模擬與數值皆為教學示意，用來建立直覺；實際評估請以實物在多種光源下比較，並以專業鑑定證書為準。
