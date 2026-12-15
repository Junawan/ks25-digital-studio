import OmnichannelWorkspace from "../components/OmnichannelWorkspace";

const canStartAuthorization = Boolean(
  process.env.SHOPEE_PARTNER_ID
  && process.env.SHOPEE_PARTNER_KEY
  && process.env.SHOPEE_REDIRECT_URI,
);

export default function OmnichannelPage() {
  return <OmnichannelWorkspace canStartAuthorization={canStartAuthorization} />;
}
