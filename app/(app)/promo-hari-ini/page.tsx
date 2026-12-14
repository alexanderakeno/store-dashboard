import Link from "next/link";
import { EmptyBlock, PageIntro, Panel } from "@/components/kit";
import { appConfig } from "@/config/app";
import { requireSession } from "@/lib/auth/session";
import { daysLeft, pwpEnd } from "@/lib/domain/pwpPromo";
import { promoState, type PromoState } from "@/lib/domain/samsungPromo";
import { todayIn } from "@/lib/domain/period";
import { dateLong, dateShort } from "@/lib/format";
import { getPwpPromo } from "@/lib/pwpPromo";
import { getBankPromo } from "@/lib/bankPromo";
import { itemHeadline } from "@/lib/domain/bankPromo";
import { getSamsungPromo } from "@/lib/samsungPromo";
import type { PromoRange } from "@/types/samsungPromo";
import type { ISODate } from "@/types/domain";

/** One line of the cheat sheet. */
interface Row {
  key: string;
  category: "Bank" | "PWP" | "Samsung";
  brand: string;
  title: string;
  detail: string;
  state: PromoState;
  start: ISODate | null;
  end: ISODate | null;
  left: number | null;
  href: string;
}

const FURTHER = "2099";
const endOfRanges = (ranges: PromoRange[], today: ISODate): ISODate | null => {
  const r = ranges.find((x) => x.from <= today && today <= x.to) ?? ranges.filter((x) => x.from > today).sort((a, b) => a.from.localeCompare(b.from))[0];
  return !r || r.to.startsWith(FURTHER) ? null : r.to;
};
const startOf = (ranges: PromoRange[], today: ISODate) => ranges.filter((r) => r.from > today).map((r) => r.from).sort()[0] ?? null;

const CATS: Array<{ key: Row["category"]; label: string; href: string }> = [
  { key: "Bank", label: "Promo Bank", href: "/promo-bank" },
  { key: "PWP", label: "Promo PWP", href: "/promo-pwp" },
  { key: "Samsung", label: "Promo Samsung", href: "/promo-samsung" },
];

export default async function PromoTodayPage() {
  await requireSession();
  const today = todayIn(appConfig().timeZone);
  const [pwp, samsung, bank] = await Promise.all([getPwpPromo().catch(() => null), getSamsungPromo().catch(() => null), getBankPromo().catch(() => null)]);
  const rows: Row[] = [];

  for (const l of bank?.letters ?? []) {
    for (const it of l.items) {
      const state = promoState(it.ranges, today);
      if (state === "selesai") continue;
      const end = endOfRanges(it.ranges, today);
      rows.push({
        key: `bank-${l.id}-${it.id}`, category: "Bank", brand: it.kind === "bnpl" ? "BNPL" : "-", title: `${it.provider} · ${it.name}`,
        detail: [itemHeadline(it), it.products, it.codes.length ? `Kode: ${it.codes.join(", ")}` : ""].filter(Boolean).join(" · "),
        state, start: state === "akan" ? startOf(it.ranges, today) : null, end, left: daysLeft(end, today), href: "/promo-bank",
      });
    }
  }

  for (const p of pwp?.programs ?? []) {
    const state = promoState(p.ranges, today);
    if (state === "selesai") continue; // expired promos disappear on their own
    const end = pwpEnd(p, today);
    const maxCb = Math.max(0, ...p.offers.map((o) => o.cashback));
    rows.push({
      key: `pwp-${p.id}`, category: "PWP", brand: p.brand || "-", title: p.title || p.sheet,
      detail: `${p.devices.length} tipe · ${p.offers.length} pilihan aksesoris${maxCb ? ` · cashback s/d Rp${maxCb.toLocaleString("id-ID")}` : ""}`,
      state, start: state === "akan" ? startOf(p.ranges, today) : null, end, left: daysLeft(end, today),
      href: `/promo-pwp?b=${encodeURIComponent(p.brand)}`,
    });
  }

  for (const p of samsung?.programs ?? []) {
    const ranges = samsung!.sheets.find((s) => s.program === p.no && s.ranges.length)?.ranges ?? p.ranges;
    const state = promoState(ranges, today);
    if (state === "selesai") continue;
    const end = endOfRanges(ranges, today);
    rows.push({
      key: `ss-${p.no}`, category: "Samsung", brand: "Samsung", title: `${p.type ? `${p.type} · ` : ""}${p.name}`,
      detail: p.mechanism.replace(/\s+/g, " ").slice(0, 180), state, start: state === "akan" ? startOf(ranges, today) : null,
      end, left: daysLeft(end, today), href: "/promo-samsung",
    });
  }

  const order = (r: Row) => (r.state === "aktif" ? 0 : 1);
  rows.sort((a, b) => order(a) - order(b) || (a.left ?? 9999) - (b.left ?? 9999) || a.brand.localeCompare(b.brand));
  const active = rows.filter((r) => r.state === "aktif");
  const soon = active.filter((r) => r.left != null && r.left <= 3);

  return (
    <div className="sd-content">
      <PageIntro
        title="Promo Hari Ini"
        desc={`Cheat sheet promo yang berjalan ${dateLong(today)}. Promo yang sudah lewat tanggalnya otomatis hilang dari daftar.`}
      />
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="sd-panel p-3"><p className="text-xs text-slate-500">Promo aktif</p><p className="text-2xl font-bold">{active.length}</p></div>
        <div className="sd-panel p-3"><p className="text-xs text-slate-500">Berakhir ≤ 3 hari</p><p className="text-2xl font-bold text-rose-600">{soon.length}</p></div>
        {CATS.map((c) => (
          <Link key={c.key} href={c.href} className="sd-panel p-3 hover:ring-2 hover:ring-amber-300"><p className="text-xs text-slate-500">{c.label}</p><p className="text-2xl font-bold">{active.filter((r) => r.category === c.key).length}</p></Link>
        ))}
      </section>

      {!rows.length ? (
        <EmptyBlock title="Belum ada promo yang berjalan" need={false}>Upload file promo di menu Promo Bank / Promo PWP / Promo Samsung.</EmptyBlock>
      ) : (
        CATS.map((c) => {
          const list = rows.filter((r) => r.category === c.key);
          if (!list.length && c.key !== "Bank") return null;
          return (
            <Panel key={c.key} title={c.label} right={<Link href={c.href} className="text-sm font-semibold text-blue-600">Detail →</Link>}>
              {!list.length ? (
                <p className="text-sm text-slate-500">Belum ada promo bank yang berjalan. Admin upload program letter di menu Promo Bank.</p>
              ) : (
                <ul className="divide-y divide-slate-200 dark:divide-slate-700">
                  {list.map((r) => (
                    <li key={r.key} className="flex flex-wrap items-start justify-between gap-2 py-2.5">
                      <Link href={r.href} className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-slate-950">{r.brand !== "Samsung" && r.brand !== "-" && r.brand !== "BNPL" ? `${r.brand} · ` : ""}{r.title}</p>
                        {r.detail && <p className="text-sm text-slate-500">{r.detail}</p>}
                      </Link>
                      <span className={`sd-pill shrink-0 !py-1 text-xs ${r.state === "akan" ? "" : r.left != null && r.left <= 3 ? "!bg-rose-100 !text-rose-700" : "!bg-emerald-100 !text-emerald-700"}`}>
                        {r.state === "akan" ? `Mulai ${r.start ? dateShort(r.start) : "-"}` : r.end ? `s/d ${dateShort(r.end)} · ${r.left} hari lagi` : "Sampai pemberitahuan"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          );
        })
      )}
    </div>
  );
}
