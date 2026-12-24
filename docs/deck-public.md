# 公開頁與編輯器對接

沿用 [快照及試聽契約](deck.md) 與 `app/lib/deck/schema.ts`。編輯器以完整物件儲存，保留未知文案鍵、非可見欄位及穩定 ID。發布整份快照後，公開頁才讀得到。草稿停播仍即時生效。區段隱藏只調整排版，撤下內容要取消列出並重新發布，停播用 playable。

## 版面

兩頁各自以 order 排序，未指定的段落依下表附加。sections 對應鍵設為 false 會隱藏區段及選單連結。text 的每個值均為含 zh、en 的物件，空字串沿用介面預設。

| 頁面 | 區段預設順序 | text 可用鍵 |
| --- | --- | --- |
| home | machine、works、video、services、process、contact | machine、works、video、services、processTitle、brief、quote、production、delivery、contactTitle |
| software | hero、works、asks、honors、contact | hero、asks、honors、contact、web、app、mobile、site，以及各類別的 webProject、appProject、mobileProject、siteProject |

- 首頁 tracks 分類用 mix、original、transition。第一首優先選可比較檔，後續隨機不重複。beforeId 和 afterId 對應前後，comparison 為 vocal 時可再給 vocalId。highlight 優先於 cue 作為跳點，end 為結束秒數。純標題選 title，YouTube 用 videoId 關聯已列出影片。
- software.projects 首筆可見項目為主打，其餘依序呈現。類別的 Project 文案值填對應專案 id。screenIds 可填已備妥的圖片 ID，或填 placement 為 software 的影片 id，影片優先。避免影片和圖片 ID 重名。actions 用 HTTPS。保留 role、technology 供編輯，公開卡片顯示名稱、描述和操作連結。
- 影片集中在 home.videos。placement 分 home、track、software。coverId 與截圖須引用同站已就緒的圖片，經 `/api/deck/picture/:id` 讀取。外部影片 sourceId 只放平台片號，embed 關閉時提供外連，開啟仍待訪客點擊同意。請勿載入第三方縮圖。
- 自存影片採有權限的 PUT `/api/studio/deck/audio`，送原始 MP4 或 WebM、正確 MIME、長度與 X-Duration-Ms，沿用 CSRF。上限 95 MiB、一小時。回傳 id 放在 sourceId，source 設 file，允許播放須開 embed。取票用影片項目 id 和 side 為 video，沿用 180 秒與逐段驗權。更新時既有舊格式票須重取。
- 價格、工期、交付與折扣沿用各服務的現行資料。英文在台幣後附最近已公布且有效的換算整數美元，失效只留台幣。四個服務連回同語首頁的 service 參數及 contact 錨點。聯絡內容只在瀏覽器組稿，由訪客自行複製或開 Gmail。法律文件依語言、種類與生效時間判斷，缺件時不列連結，直訪顯示未發布。

## 試用與驗證

- 在隔離的本機 Worker 環境套用至 0012，設定 APP_ORIGIN 為本機實際來源（例如 http://127.0.0.1:8787），並設定 DECK_PREVIEW=on。PR 試用在產生設定時明確傳入 DECK_PREVIEW=on，只接受相符的 PR Worker 來源。部署驗收用 E2E_DECK=1 直接讀取該網址，不在共用資料庫寫入測試資料。隔離 CI 的 npm run test:e2e:ci 先驗無快照的新版，再用本機測試資料跑完整舊版。試用不寫開關，沒有發布版本時顯示空版面。僅使用自製測試音。
- 一般環境須同時有新版開關與發布版本，否則沿用舊頁。四步委託維持獨立開關，試用強制關閉。不得以發布文件代替開啟委託。
- 檢查 /zh、/en 及其 /software、/mixing/full、/mixing/vocal、/song-transition/simple、/song-transition/edit、/terms、/privacy、未知路徑與模擬伺服器失敗。執行 `npm run check`，瀏覽器另驗窄版、切語、組稿、試聽與同意前零外連。
