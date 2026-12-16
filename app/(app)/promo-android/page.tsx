import { redirect } from "next/navigation";

/** Old link: now a category of the Promo menu. */
export default function Page() {
  redirect("/promo?c=android");
}
