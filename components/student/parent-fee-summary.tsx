"use client";

import { RecordPages } from "@/components/shared/record-pages";

import { KsiFeatureIcon } from "@/components/shared/ksi-feature-icon";
import { useEffect, useState } from "react";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";

type Fee = { id: string; name: string; total: number; paid: number; outstanding: number };
const currency = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", minimumFractionDigits: 0 });
const money = (kobo: number) => currency.format(kobo / 100);

export function ParentFeeSummary() {
  const [fees, setFees] = useState<Fee[]>([]);
  const [unavailable, setUnavailable] = useState<"" | "not-linked" | "temporary">("");
  const [loading, setLoading] = useState(true);
  const [downloading,setDownloading]=useState("");
  const [receiptError,setReceiptError]=useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const { data: { session } } = await getBrowserSupabaseClient().auth.getSession();
      if (controller.signal.aborted) return;
      if (!session) throw new Error("Sign in to view fees.");
      const response = await fetch("/api/learning/parent-fees", {
        headers: { Authorization: "Bearer " + session.access_token }, signal: controller.signal,
      });
      if (response.status === 403 || response.status === 404) {
        if (!controller.signal.aborted) { setFees([]); setUnavailable("not-linked"); }
        return;
      }
      if (!response.ok) throw new Error();
      const data = await response.json() as { fees: Fee[] };
      if (!controller.signal.aborted) setFees(data.fees);
    }
    void load().catch(() => { if (!controller.signal.aborted) { setFees([]); setUnavailable("temporary"); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);

  async function downloadReceipt(id:string) {
    setDownloading(id);
    setReceiptError("");
    try {
      const {data:{session}}=await getBrowserSupabaseClient().auth.getSession();
      if(!session) throw new Error("Sign in to download the receipt.");
      const response=await fetch("/api/learning/parent-fees?"+new URLSearchParams({receipt:id}),{
        cache:"no-store", headers:{Authorization:"Bearer "+session.access_token},
      });
      if(!response.ok) throw new Error("The receipt could not be downloaded.");
      const url=URL.createObjectURL(await response.blob());
      const link=document.createElement("a");
      link.href=url;
      link.download="learner-fee-summary.pdf";
      link.click();
      window.setTimeout(()=>URL.revokeObjectURL(url),3000);
    } catch(cause) {setReceiptError(cause instanceof Error ? cause.message : "The receipt could not be downloaded.");}
    finally {setDownloading("");}
  }

  return <section id="school-fees" tabIndex={-1} className="scroll-mt-5 space-y-3 rounded-2xl border border-slate-200 bg-white p-5" aria-labelledby="parent-fees-heading">
    <h2 id="parent-fees-heading" className="text-lg font-semibold"><KsiFeatureIcon feature="fees" size="md" />School fees</h2>
    {receiptError && <p role="alert" className="text-sm text-rose-800">{receiptError}</p>}
    {loading && <p role="status" className="text-sm text-slate-600">Loading school fees…</p>}
    {unavailable === "not-linked" && <p role="status" className="text-sm text-slate-600">School fee records are not currently linked or available for this account. Contact your school.</p>}
    {unavailable === "temporary" && <p role="status" className="text-sm text-slate-600">Fees are temporarily unavailable. No balance can be confirmed right now.</p>}
    {!loading && !unavailable && fees.length === 0 && <p className="text-sm text-slate-600">No fee records are available yet. Contact your school if you need a receipt.</p>}
    {<RecordPages items={fees}  render={fee => <div key={fee.id} className="space-y-1 border-t border-slate-200 pt-3">
      <h3 className="break-words font-medium">{fee.name}</h3>
      <p>{money(fee.paid)} paid of {money(fee.total)}</p>
      <p className="font-semibold">{money(fee.outstanding)} outstanding</p>
      <button type="button" className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm font-semibold disabled:opacity-50"
        disabled={Boolean(downloading)} onClick={()=>void downloadReceipt(fee.id)}>
        {downloading===fee.id ? "Downloading…" : "Download fee summary receipt"}
      </button>
    </div>} />}
  </section>;
}
