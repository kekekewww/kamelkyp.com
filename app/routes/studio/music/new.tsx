/** `/studio/music/new`: quick create (title), then the editor. */
import { Link } from "react-router";
import { StudioPage } from "../../../components/studio/shell/studio-page";
import {
  IntentButton,
  LocalizedTextField,
  StudioForm,
} from "../../../components/studio/ui";
import { handleMusicCreate } from "../../../lib/cms/repositories/music.server";
import {
  withOwner,
  withOwnerMutation,
} from "../../../lib/cms/studio/auth.server";
import musicStyles from "../../../styles/studio/music.css?url";

export const links = () => [{ rel: "stylesheet", href: musicStyles }];

export const loader = withOwner(() => null);

export const action = withOwnerMutation(handleMusicCreate);

export default function NewMusicRoute() {
  return (
    <StudioPage
      title="新增音樂"
      breadcrumb={<Link to="/studio/music">音樂</Link>}
      width="narrow"
    >
      <StudioForm className="studio-music-new">
        <LocalizedTextField
          name="title"
          label="標題"
          required
          sameInBoth
          maxLength={200}
          hint="所有內容之後都可以修改。藝人預設為 Kamel。"
        />
        <div className="studio-music-new__actions">
          <IntentButton intent="create" variant="primary">
            建立並編輯
          </IntentButton>
          <Link className="studio-link" to="/studio/music">
            取消
          </Link>
        </div>
      </StudioForm>
    </StudioPage>
  );
}
