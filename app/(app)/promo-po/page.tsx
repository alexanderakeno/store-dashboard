import { redirect } from "next/navigation";

/** Promo PO now lives in the Promo menu (category "PO"). */
export default function PromoPoPage() {
  redirect("/promo?c=po");
}
