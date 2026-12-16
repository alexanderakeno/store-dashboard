import { EmptyBlock, PageIntro, Panel } from "@/components/kit";
import { RetryButton } from "@/components/kit/RetryButton";
import { BankPromoForm, DeleteLetter } from "@/components/modules/BankPromoForm";
import { BankRow, BnplGroup } from "@/components/modules/BankPromoView";
import { BankPromoCalc } from "@/components/modules/BankPromoCalc";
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
  const sort = (a: { it: BankPromoItem }, b: { it: BankPromoItem }) => order(a.it, today) - order(b.it, today) || a.it.provider.localeCompare(b.it.provider);
  const bank = all.filter((x) => x.it.kind === "bank").sort(sort);
  const bnpl = all.filter((x) => x.it.kind === "bnpl").sort(sort);
  const groups = [...bnpl.reduce((m, { it }) => m.set(it.provider, [...(m.get(it.provider) ?? []), it]), new Map<string, BankPromoItem[]>())];
  const letters = data.letters.filter((l) => l.items.some((it) => itemState(it, today) !== "selesai"));
  const old = data.letters.filter((l) => !letters.includes(l));

  return (
    <div className="sd-content">
      <PageIntro title="Promo Bank" desc="Promo kartu kredit/debit & BNPL yang berlaku hari ini. Promo yang sudah lewat periodenya otomatis tidak tampil." />

      {!all.length && <Panel><EmptyBlock title="Belum ada promo bank yang berjalan" need={false}>{isAdmin ? "Upload program letter di bawah." : "Minta admin upload program letter promo bank."}</EmptyBlock></Panel>}

      {all.length > 0 && (
        <Panel title="Cek promo untuk harga ini" desc="Yang tampil hanya promo yang berjalan hari ini.">
          <BankPromoCalc items={all.filter(({ it }) => itemState(it, today) === "aktif").map(({ it }) => it)} />
        </Panel>
      )}
      {(bank.length > 0 || bnpl.length > 0) && (
        <div className="grid items-start gap-5 lg:grid-cols-2">
          {bank.length > 0 && (
            <Panel title="Kartu Kredit / Debit" desc={`${bank.length} promo`}>
              <div>{bank.map(({ it }) => <BankRow key={it.id} it={it} today={today} />)}</div>
            </Panel>
          )}
          {bnpl.length > 0 && (
            <Panel title="BNPL / Paylater" desc={`${bnpl.length} promo`}>
              <div>{groups.map(([p, items], i) => <BnplGroup key={p} provider={p} items={items} today={today} open={i === 0} />)}</div>
            </Panel>
          )}
        </div>
      )}

      {letters.map((l) => l.terms.length > 0 && (
        <details key={l.id} className="sd-panel p-4">
          <summary className="cursor-pointer font-bold">Syarat &amp; Ketentuan: {l.title}</summary>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-600">{l.terms.map((t, i) => <li key={i}>{t}</li>)}</ol>
        </details>
      ))}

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
