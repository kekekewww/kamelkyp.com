# 新版頁面與試聽契約

適用於第二階段公開頁與第三階段編輯器。先依序套用 0011、0012。兩個開關的預設值都是關，缺列也視為關閉。沒有公開切換 API。新資料獨立存放，舊版 CMS 快照與檢視保持 v1。還原程式時保留新表，切回沒有委託開關的舊程式前要先確認舊表單不會因文件已生效而開放。

## 公開讀取

從 `app/lib/deck/store.server.ts` 呼叫 `switches(db)`。僅在 `redesign` 為真時用 `readPublished(db)` 取得已發布內容，回傳 null 時保留原頁。避免快取播放狀態。讀取會排除未列出項目，套用即時停播，請勿直接對外回傳 SQL 檢視、草稿或版本紀錄。傳入 `analysisFor(db,site)` 可依音檔 ID 查詢 durationMs、waveform 和 volume。隨機播放使用 `randomTrack(site)`，無可播檔案時回傳 null。

委託只認 `site_switch.commission_enabled = 1`，與新版及法律發布互相獨立。開啟時仍需原有價格、文件和送件檢查。關閉時四種表單在兩語皆為 404，格式正確的 prepare、submit 請求回 403 與 `commission_closed`。不得把本機正向測試的開關設定加入共用試用環境。

## 草稿與歷史

結構以 `app/lib/deck/schema.ts` 的 SiteSchema 為準。最小草稿為 `{"schema_version":1,"home":{},"software":{}}`。每頁有雙語文案 text、區段布林值 sections、區段 ID 順序 order。各清單按陣列順序呈現，項目均有不重複的 id、雙語 title、listed。雙語物件含 zh 及 en。沿用相同 ID 才能逐項退版及停播。

| 路徑 | 欄位與單位 |
| --- | --- |
| home.tracks | category、subtitle、source（file / youtube / title）、playable 預設 true、beforeId、afterId、vocalId、videoId、comparison（mix / vocal / transition / none）、highlight、cue、end 以秒計。file 必須有 afterId |
| home.videos | source（youtube / instagram / file）、sourceId、placement（home / track / software）、embed、coverId、durationMs |
| software.projects | description、role、technology、screenIds、actions（雙語 label、HTTPS url），第一筆可見項目作主打 |
| software.recognitions | kind（award / publication / press）、date（年、年月或年月日）、url、description |

後台限擁有者。寫入走 studioFetch，攜帶 X-Studio-CSRF。GET `/api/studio/deck` 回傳 site、revision、publishedId、analysis、versions（id、revision、published_at）及 switches。POST 同路徑送 JSON，每次成功回傳 site、revision、publishedId。下次使用新 revision。

- `{"op":"save","revision":0,"site":{"schema_version":1,"home":{},"software":{}}}` 是空站範例。實際編輯應提交讀回後修改的完整物件。全批一起儲存，上限 800000 bytes。
- `{"op":"publish","revision":1}` 以同一交易新增不可覆寫的版本並換發布指標。不會切站。可帶 units 只發布部分修改，另有 withdraw 與 rollback，見 [網頁編輯器](deck-editor.md)。
- `restore` 帶當前 revision、歷史版本 UUID 欄位 version。省略範圍還原整份，或指定 page 為 home / software，或指定 `"item":{"collection":"tracks","id":"sample"}`。四種清單均支援，保留當前位置，已移除項目附加於末端。只寫草稿，須再發布才公開。
- 409 表示其他人已更新，保留本地編輯再重讀合併。404 表示版本或項目不存在。422 含格式錯誤、音檔不存在或影片關聯無效。單項復原缺少關聯時可改用整頁復原。

## 試聽

後台 `/studio/music/deck` 接受多個完成版，每首可配一個處理前檔案。瀏覽器依序解碼，每 100 毫秒一個峰值，整檔計算線性 RMS 音量。標題預填自檔名，請在儲存前確認。上傳請求不傳原檔名。

1. PUT `/api/studio/deck/audio` 傳原始位元組，帶 MIME、長度、X-Duration-Ms、X-Volume（0 到 1）、X-Peaks（峰值乘 255 取整數後的位元組轉 Base64）。上限一小時及既有音檔大小限制。每次回傳新 id。先上傳再整批儲存草稿。中斷時可能留下未引用的加密檔，不自動刪除。
2. 草稿向同路徑 POST，公開版向 `/api/deck/audio` 同源 POST，送 application/json，例如 `{"id":"sample","side":"after"}`。id 是曲目 ID，side 支援 before、after、vocal。回傳 url、expiresAt（伺服器時鐘，Unix 毫秒）和 validFor（發票當下的剩餘毫秒，最多 180000）。用送出請求後經過的時間倒數 validFor，不拿裝置時鐘比 expiresAt。公開版須已切新版、已發布、已列出且可播。草稿票不能用於公開端。
3. url 有效 180 秒，不要記錄或持久化。GET 單一 Range 每次最多 512 KiB，回 206，無效範圍回 416。HEAD 可取長度。過期需重新取票並回原秒數。每次分段都重新核對權限。草稿明確儲存 playable=false 立即阻止公開取票與後續讀取，再開需重新發布。已接收的音訊無法收回。
4. 新音檔以隨機路徑逐塊加密，只經受控路由解密。舊媒體庫保持相容，不可把舊公開媒體 ID 當新版音檔。短效網址不能防止錄音或授權期間複製。

本地範例見 tests/worker/deck-site.test.ts 與 tests/e2e-studio/deck.spec.ts，後者自行產生測試音，涵蓋兩檔上傳、跨段跳轉、前後切換及停播重載。
