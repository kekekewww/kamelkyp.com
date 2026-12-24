import {
  type LoaderFunctionArgs,
  type MetaFunction,
  useLoaderData,
} from "react-router";
import { serviceMeta } from "../../components/deck/search-meta";
import { loadServiceDetail } from "../../components/services/service-detail-loader.server";
import { ServiceOverview } from "../../components/services/service-overview";

export async function loader(args: LoaderFunctionArgs) {
  return loadServiceDetail(args, "vocal_mix");
}

export const meta: MetaFunction<typeof loader> = (args) =>
  serviceMeta("vocal_mix", args);

export default function VocalMixRoute() {
  const data = useLoaderData<typeof loader>();
  return <ServiceOverview {...data} />;
}
