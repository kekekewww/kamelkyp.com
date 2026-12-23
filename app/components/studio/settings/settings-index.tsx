/** Studio → Settings: the four settings screens, one line each. */
import { Link } from "react-router";
import { StudioPage } from "../shell/studio-page";

const SCREENS = [
  {
    to: "/studio/settings/brand",
    title: "品牌",
    body: "名稱、標語、主視覺文字與按鈕、「關於」文案、能力範圍、聯絡信箱、肖像照與標誌。",
  },
  {
    to: "/studio/settings/site",
    title: "網站設定",
    body: "標題與說明、社群分享圖片、導覽、頁尾、接案狀態、主頁區塊與服務頁面文案。",
  },
  {
    to: "/studio/settings/taxonomies",
    title: "分類與標籤",
    body: "作品類別、獲獎與肯定類型、服務群組與文章類別。",
  },
  {
    to: "/studio/settings/footer",
    title: "頁尾",
    body: "頁尾群組的順序、顯示與名稱，以及自訂連結群組。",
  },
];

export function SettingsIndex() {
  return (
    <StudioPage title="設定" width="narrow">
      <p className="studio-hint">
        設定儲存後立即套用到正式網站，沒有草稿階段。
      </p>
      <ul className="studio-settings-index" aria-label="設定頁面">
        {SCREENS.map((screen) => (
          <li className="studio-settings-index__row" key={screen.to}>
            <Link className="studio-settings-index__link" to={screen.to}>
              <span className="studio-settings-index__title">
                {screen.title}
              </span>
              <span className="studio-settings-index__body">{screen.body}</span>
            </Link>
          </li>
        ))}
      </ul>
    </StudioPage>
  );
}
