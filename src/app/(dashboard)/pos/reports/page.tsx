import ReportPage from "@/modules/pos/report/pages/ReportPage";
import PosAdminGate from "@/modules/pos/shared/components/PosAdminGate";

export default function Page() {
  return (
    <PosAdminGate>
      <ReportPage />
    </PosAdminGate>
  );
}
