import OmnichannelWorkspace from "../components/OmnichannelWorkspace";
import { getShopeeEnvironmentAvailability } from "../shopee/config";
import { isTikTokShopConfigured } from "../tiktok/config";

export default function OmnichannelPage() {
  return <OmnichannelWorkspace environmentAvailable={getShopeeEnvironmentAvailability()} tiktokConfigured={isTikTokShopConfigured()} />;
}
