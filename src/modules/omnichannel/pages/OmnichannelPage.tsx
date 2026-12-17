import OmnichannelWorkspace from "../components/OmnichannelWorkspace";
import { getShopeeEnvironmentAvailability } from "../shopee/config";

export default function OmnichannelPage() {
  return <OmnichannelWorkspace environmentAvailable={getShopeeEnvironmentAvailability()} />;
}
