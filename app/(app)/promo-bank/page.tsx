import { EmptyBlock, PageIntro, Panel } from "@/components/kit";
import { RetryButton } from "@/components/kit/RetryButton";
import { BankPromoForm, DeleteLetter } from "@/components/modules/BankPromoForm";
import { BankPromoBrowser } from "@/components/modules/BankPromoBrowser";
import { appConfig } from "@/config/app";
import { requireSession } from "@/lib/auth/session";
import { getBankPromo } from "@/lib/bankPromo";
import { itemState } from "@/lib/domain/bankPromo";
import { todayIn } from "@/lib/domain/period";
import { dateShort, timeAgo } from "@/lib/format";
import type { BankPromo, BankPromoItem } from "@/types/bankPromo";

const order = (it: BankPromoItem, today: string) => (itemState(it, today) === "aktif" ? 0 : 1);

export default async function PromoBankPage() {
  const session = await requireSession();
  const isAdmin = session.role === "admin";
  const today = todayIn(appConfig().timeZone);
  let data: BankPromo;
  try {
    data = await getBankPromo();
  } catch (e) {
    return (
      <div className="sd-content">
        <PageIntro title="Promo Bank" />
        <Panel>
          <div className="space-y-3" role="alert">
            <EmptyBlock title="Promo bank gagal dimuat" need={false}>Google Sheet (tab APP_BankPromo) tidak bisa dibaca saat ini: {(e as Error).message}</EmptyBlock>
            <div className="flex justify-center"><RetryButton /></div>
          </div>
        </Panel>
      </div>
    );
  }

  // expired promos are not shown (each line has its own period)
  const all = data.letters.flatMap((l) => l.items.map((it) => ({ it, letter: l }))).filter(({ it }) => itemState(it, today) !== "selesai");
  const letters = data.letters.filter((l) => l.items.some((it) => itemState(it, today) !== "selesai"));
  const old = data.letters.filter((l) => !letters.includes(l));

  return (
    <div className="sd-content">
      <PageIntro title="Promo Bank" desc="Klik nama program untuk melihat bank & BNPL yang ikut, lalu klik bank untuk detail promonya. Promo yang lewat periodenya otomatis hilang." />

      {!all.length && <Panel><EmptyBlock title="Belum ada promo bank yang berjalan" need={false}>{isAdmin ? "Upload program letter di bawah." : "Minta admin upload program letter promo bank."}</EmptyBlock></Panel>}

      {letters.length > 0 && (
        <BankPromoBrowser
          today={today}
          letters={letters.map((l) => ({ id: l.id, title: l.title, ranges: l.ranges, terms: l.terms, items: l.items.filter((it) => itemState(it, today) !== "selesai").sort((x, y) => order(x, today) - order(y, today)) }))}
        />
      )}

      {isAdmin && (
        <Panel title="Upload program letter">
          <BankPromoForm />
          {data.letters.length > 0 && (
            <ul className="mt-4 divide-y divide-slate-200 text-sm dark:divide-slate-700">
              {[...letters, ...old].map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-2 py-2">
                  <span className="min-w-0">
                    <b>{l.title}</b>{old.includes(l) ? <span className="text-slate-400"> (sudah berakhir)</span> : null}
                    <span className="block text-xs text-slate-500">{l.source} · {l.items.length} promo{l.ranges[0] ? ` · ${dateShort(l.ranges[0].from)} – ${dateShort(l.ranges[l.ranges.length - 1].to)}` : ""}{l.updatedAt ? ` · diimport ${timeAgo(Date.parse(l.updatedAt))}` : ""}</span>
                  </span>
                  <DeleteLetter id={l.id} title={l.title} />
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}
    </div>
  );
}
