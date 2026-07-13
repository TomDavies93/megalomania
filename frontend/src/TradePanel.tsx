// TradePanel.tsx
// GDD §9 + formulas §6. Three sub-sections: the Gold market (buy/sell
// against the world at the computed price — the savings/inflation-hedge
// mechanic and the real-money purchase hook), the resource/land order
// board (single-sided sell orders; land sales enforce the shared daily
// cap server-side and surface a clear error when hit), and direct
// transfers plus a recent-transactions ledger.

import { useEffect, useState } from "react";
import type { Country, MarketOrder, TransactionEntry } from "./api";
import {
  getGoldPrice,
  buyGold,
  sellGold,
  getMarketOrders,
  postSellOrder,
  buyFromOrder,
  cancelOrder,
  transferResource,
  getTransactions,
  listCountries,
} from "./api";

const RESOURCES = ["land", "metal", "oil", "wood", "uranium", "food"] as const;

export function TradePanel({ country, onChanged, refreshKey }: { country: Country; onChanged: () => void; refreshKey: number }) {
  const [goldPrice, setGoldPrice] = useState(0);
  const [goldQty, setGoldQty] = useState(1);
  const [orders, setOrders] = useState<MarketOrder[]>([]);
  const [orderFilter, setOrderFilter] = useState<(typeof RESOURCES)[number]>("land");
  const [sellResource, setSellResource] = useState<(typeof RESOURCES)[number]>("land");
  const [sellQty, setSellQty] = useState(1);
  const [sellPrice, setSellPrice] = useState(1);
  const [transactions, setTransactions] = useState<TransactionEntry[]>([]);
  const [allCountries, setAllCountries] = useState<{ id: number; country_name: string }[]>([]);
  const [transferTarget, setTransferTarget] = useState<number | null>(null);
  const [transferResourceType, setTransferResourceType] = useState<string>("money");
  const [transferAmount, setTransferAmount] = useState(1);
  const [notice, setNotice] = useState<string | null>(null);

  async function refresh() {
    const [gp, ords, tx, countries] = await Promise.all([
      getGoldPrice(),
      getMarketOrders(orderFilter),
      getTransactions(country.id),
      listCountries(),
    ]);
    setGoldPrice(gp.price);
    setOrders(ords);
    setTransactions(tx);
    setAllCountries(countries.filter((c) => c.id !== country.id));
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [country.id, orderFilter, refreshKey]);

  async function handleBuyGold() {
    const r = await buyGold(country.id, goldQty);
    setNotice(r.ok ? `Bought ${goldQty} gold.` : r.error ?? "Failed");
    onChanged();
    await refresh();
  }

  async function handleSellGold() {
    const r = await sellGold(country.id, goldQty);
    setNotice(r.ok ? `Sold ${goldQty} gold.` : r.error ?? "Failed");
    onChanged();
    await refresh();
  }

  async function handlePostSellOrder() {
    const r = await postSellOrder(country.id, sellResource, sellQty, sellPrice);
    setNotice(r.ok ? "Order listed." : r.error ?? "Failed");
    onChanged();
    await refresh();
  }

  async function handleBuyOrder(order: MarketOrder) {
    const r = await buyFromOrder(order.id, country.id, order.quantity_remaining);
    setNotice(r.ok ? "Purchase complete." : r.error ?? "Failed");
    onChanged();
    await refresh();
  }

  async function handleCancelOrder(order: MarketOrder) {
    const r = await cancelOrder(order.id, country.id);
    setNotice(r.ok ? "Order cancelled — resource returned." : r.error ?? "Failed");
    onChanged();
    await refresh();
  }

  async function handleTransfer() {
    if (!transferTarget) return;
    const r = await transferResource(country.id, transferTarget, transferResourceType, transferAmount);
    setNotice(r.ok ? "Transfer sent." : r.error ?? "Failed");
    onChanged();
    await refresh();
  }

  return (
    <section className="bg-[var(--bg-panel)]/60 rounded-2xl p-6 border border-white/5 space-y-6">
      <h2 className="text-sm uppercase tracking-wide text-[var(--text-muted)]">Trade</h2>

      {/* Gold market */}
      <div>
        <h3 className="text-xs uppercase tracking-wide text-[var(--text-muted)] mb-2">
          Gold Market — current price {goldPrice.toFixed(4)}/unit
        </h3>
        <p className="text-xs text-[var(--text-muted)] mb-2">
          Gold's price rises with the planet's age and average income — a way to save value
          across the long run of the game.
        </p>
        <div className="flex items-center gap-2">
          <input
            type="number"
            min={1}
            value={goldQty}
            onChange={(e) => setGoldQty(Number(e.target.value))}
            className="w-20 bg-black/20 border border-white/10 rounded px-2 py-1 text-xs"
          />
          <button
            onClick={handleBuyGold}
            className="text-xs rounded-full px-3 py-1 bg-[var(--accent-primary)] text-[var(--bg-deep)] font-medium"
          >
            Buy Gold
          </button>
          <button
            onClick={handleSellGold}
            className="text-xs rounded-full px-3 py-1 bg-[var(--accent-secondary)] text-[var(--text-primary)] font-medium"
          >
            Sell Gold
          </button>
          <span className="text-xs text-[var(--text-muted)]">
            You hold {country.gold_reserve?.toFixed?.(2) ?? "0"} gold
          </span>
        </div>
      </div>

      {/* Resource / land market */}
      <div className="pt-4 border-t border-white/5">
        <h3 className="text-xs uppercase tracking-wide text-[var(--text-muted)] mb-2">
          Resource &amp; Land Market
        </h3>
        <p className="text-xs text-[var(--text-muted)] mb-2">
          Land sales are capped planet-wide at 0.5% of total land per day — if everyone's
          selling and nobody's buying, further sales queue until the next reset.
        </p>

        <div className="flex flex-wrap items-center gap-2 mb-3">
          <select
            value={sellResource}
            onChange={(e) => setSellResource(e.target.value as (typeof RESOURCES)[number])}
            className="bg-black/20 border border-white/10 rounded-lg px-2 py-1 text-xs capitalize"
          >
            {RESOURCES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <input
            type="number"
            min={0.1}
            step={0.1}
            value={sellQty}
            onChange={(e) => setSellQty(Number(e.target.value))}
            placeholder="Qty"
            className="w-20 bg-black/20 border border-white/10 rounded px-2 py-1 text-xs"
          />
          <input
            type="number"
            min={0.1}
            step={0.1}
            value={sellPrice}
            onChange={(e) => setSellPrice(Number(e.target.value))}
            placeholder="Price/unit"
            className="w-24 bg-black/20 border border-white/10 rounded px-2 py-1 text-xs"
          />
          <button
            onClick={handlePostSellOrder}
            className="text-xs rounded-full px-3 py-1 bg-[var(--accent-primary)] text-[var(--bg-deep)] font-medium"
          >
            List for sale
          </button>
        </div>

        <div className="flex gap-2 mb-2 text-xs">
          <span className="text-[var(--text-muted)]">Browse:</span>
          {RESOURCES.map((r) => (
            <button
              key={r}
              onClick={() => setOrderFilter(r)}
              className={`capitalize ${orderFilter === r ? "text-[var(--accent-primary)]" : "text-[var(--text-muted)]"}`}
            >
              {r}
            </button>
          ))}
        </div>
        <ul className="space-y-1">
          {orders.map((o) => (
            <li key={o.id} className="text-xs flex justify-between items-center bg-black/10 rounded-lg px-3 py-2">
              <span>
                {o.seller_name} selling {o.quantity_remaining.toFixed(2)} {o.resource} @ {o.price_per_unit}/unit
              </span>
              {o.seller_id !== country.id ? (
                <button
                  onClick={() => handleBuyOrder(o)}
                  className="text-[var(--accent-primary)] hover:underline"
                >
                  Buy all
                </button>
              ) : (
                <button
                  onClick={() => handleCancelOrder(o)}
                  className="text-[var(--text-muted)] hover:text-[var(--accent-secondary)] hover:underline"
                >
                  Cancel
                </button>
              )}
            </li>
          ))}
          {orders.length === 0 && (
            <li className="text-xs text-[var(--text-muted)]">No open {orderFilter} orders.</li>
          )}
        </ul>
      </div>

      {/* Direct transfer */}
      <div className="pt-4 border-t border-white/5">
        <h3 className="text-xs uppercase tracking-wide text-[var(--text-muted)] mb-2">
          Direct Transfer
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={transferTarget ?? ""}
            onChange={(e) => setTransferTarget(Number(e.target.value))}
            className="bg-black/20 border border-white/10 rounded-lg px-2 py-1 text-xs"
          >
            <option value="">To…</option>
            {allCountries.map((c) => (
              <option key={c.id} value={c.id}>
                {c.country_name}
              </option>
            ))}
          </select>
          <select
            value={transferResourceType}
            onChange={(e) => setTransferResourceType(e.target.value)}
            className="bg-black/20 border border-white/10 rounded-lg px-2 py-1 text-xs capitalize"
          >
            <option value="money">Money</option>
            {RESOURCES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <input
            type="number"
            min={0.1}
            step={0.1}
            value={transferAmount}
            onChange={(e) => setTransferAmount(Number(e.target.value))}
            className="w-24 bg-black/20 border border-white/10 rounded px-2 py-1 text-xs"
          />
          <button
            onClick={handleTransfer}
            className="text-xs rounded-full px-3 py-1 bg-[var(--accent-primary)] text-[var(--bg-deep)] font-medium"
          >
            Send
          </button>
        </div>
      </div>

      {/* Transaction ledger */}
      <div className="pt-4 border-t border-white/5">
        <h3 className="text-xs uppercase tracking-wide text-[var(--text-muted)] mb-2">
          Recent Transactions
        </h3>
        <ul className="space-y-1 max-h-40 overflow-y-auto">
          {transactions.map((t) => (
            <li key={t.id} className="text-xs bg-black/10 rounded-lg px-3 py-2 flex justify-between">
              <span className="capitalize">
                {t.transaction_type.replace(/_/g, " ")} — {t.amount} {t.resource_or_currency}
                {t.counterparty_name ? ` (${t.counterparty_name})` : ""}
              </span>
              <span className="text-[var(--text-muted)]">{t.occurred_at}</span>
            </li>
          ))}
          {transactions.length === 0 && (
            <li className="text-xs text-[var(--text-muted)]">No transactions yet.</li>
          )}
        </ul>
      </div>

      {notice && <p className="text-xs text-[var(--text-muted)]">{notice}</p>}
    </section>
  );
}
