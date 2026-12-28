import type { AdminTableInfo, AdminTablesResponse } from "@ordering-at-table/shared";
import QRCode from "qrcode";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildTableGuestQrUrl,
  filterPrintableTables,
  normalizeQrBaseUrl,
} from "../../lib/adminView.js";

interface AdminQrPrintTabProps {
  tablesData: AdminTablesResponse;
  storeName: string;
  focusedTableId?: string | null;
  onClearFocusedTable?: () => void;
}

export function AdminQrPrintTab({
  tablesData,
  storeName,
  focusedTableId,
  onClearFocusedTable,
}: AdminQrPrintTabProps) {
  const [baseUrlInput, setBaseUrlInput] = useState(() => window.location.origin);
  const [areaFilter, setAreaFilter] = useState<string>("ALL");
  const [selectedTableIds, setSelectedTableIds] = useState<string[]>([]);
  const [singlePrintTableId, setSinglePrintTableId] = useState<string | null>(null);
  const [printTriggerSeq, setPrintTriggerSeq] = useState(0);
  const [qrDataUrls, setQrDataUrls] = useState<Record<string, string>>({});
  const [qrGenerating, setQrGenerating] = useState(false);
  const hasInitializedSelectionRef = useRef(false);

  const printableTables = useMemo(
    () => filterPrintableTables(tablesData.tables, areaFilter),
    [tablesData.tables, areaFilter],
  );

  // Sync selection when focusedTableId is passed from AdminTablesTab or on first active-table load
  useEffect(() => {
    const activeIds = new Set(tablesData.tables.filter((t) => t.isActive).map((t) => t.id));
    if (focusedTableId && activeIds.has(focusedTableId)) {
      hasInitializedSelectionRef.current = true;
      setAreaFilter("ALL");
      setSelectedTableIds([focusedTableId]);
      onClearFocusedTable?.();
      return;
    }
    if (!hasInitializedSelectionRef.current && activeIds.size > 0) {
      hasInitializedSelectionRef.current = true;
      setSelectedTableIds(Array.from(activeIds));
      return;
    }
    setSelectedTableIds((prev) => prev.filter((id) => activeIds.has(id)));
  }, [tablesData.tables, focusedTableId, onClearFocusedTable]);

  // Trigger window.print() after React commits singlePrintTableId / print:hidden state
  useEffect(() => {
    if (printTriggerSeq === 0) {
      return;
    }
    let innerRaf = 0;
    const outerRaf = window.requestAnimationFrame(() => {
      innerRaf = window.requestAnimationFrame(() => {
        window.print();
      });
    });
    return () => {
      window.cancelAnimationFrame(outerRaf);
      if (innerRaf !== 0) {
        window.cancelAnimationFrame(innerRaf);
      }
    };
  }, [printTriggerSeq]);

  // Clear single-table print isolation after print dialog closes
  useEffect(() => {
    const handleAfterPrint = () => {
      setSinglePrintTableId(null);
    };
    window.addEventListener("afterprint", handleAfterPrint);
    return () => window.removeEventListener("afterprint", handleAfterPrint);
  }, []);

  const baseUrlValidation = useMemo(() => normalizeQrBaseUrl(baseUrlInput), [baseUrlInput]);

  useEffect(() => {
    if (!baseUrlValidation.valid) {
      setQrDataUrls({});
      return;
    }
    const validBase = baseUrlValidation.url;
    let cancelled = false;
    setQrGenerating(true);

    void Promise.all(
      printableTables.map(async (table) => {
        const url = buildTableGuestQrUrl(validBase, table.qrToken);
        const dataUrl = await QRCode.toDataURL(url, {
          width: 512,
          margin: 1,
          errorCorrectionLevel: "M",
        });
        return [table.id, dataUrl] as const;
      }),
    )
      .then((entries) => {
        if (!cancelled) {
          setQrDataUrls(Object.fromEntries(entries));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQrDataUrls({});
        }
      })
      .finally(() => {
        if (!cancelled) {
          setQrGenerating(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [baseUrlValidation, printableTables]);

  const selectedSet = useMemo(() => new Set(selectedTableIds), [selectedTableIds]);
  const visibleSelectedCount = useMemo(
    () => printableTables.filter((t) => selectedSet.has(t.id)).length,
    [printableTables, selectedSet],
  );

  function toggleTableSelection(tableId: string) {
    setSelectedTableIds((prev) =>
      prev.includes(tableId) ? prev.filter((id) => id !== tableId) : [...prev, tableId],
    );
  }

  function handleSelectAllVisible() {
    setSelectedTableIds(printableTables.map((t) => t.id));
  }

  function handleClearSelection() {
    setSelectedTableIds([]);
  }

  function handlePrintSelected() {
    if (!baseUrlValidation.valid || visibleSelectedCount === 0) {
      return;
    }
    setSinglePrintTableId(null);
    setPrintTriggerSeq((seq) => seq + 1);
  }

  function handlePrintSingle(table: AdminTableInfo) {
    if (!baseUrlValidation.valid) {
      return;
    }
    setSinglePrintTableId(table.id);
    setPrintTriggerSeq((seq) => seq + 1);
  }

  const displayStoreName = storeName || tablesData.storeName || "Ordering at Table";

  return (
    <div className="space-y-5">
      {/* Controls bar (hidden on print) */}
      <section className="no-print space-y-4 rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-stone-900">In mã QR bàn (A4 · Offline)</h2>
            <p className="text-xs text-stone-500">
              Mã QR được tạo trực tiếp trên trình duyệt, chỉ hiển thị các bàn đang hoạt động.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSelectAllVisible}
              className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100"
            >
              Chọn tất cả ({printableTables.length})
            </button>
            <button
              type="button"
              onClick={handleClearSelection}
              className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100"
            >
              Bỏ chọn
            </button>
            <button
              type="button"
              disabled={!baseUrlValidation.valid || visibleSelectedCount === 0 || qrGenerating}
              onClick={handlePrintSelected}
              className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              In các bàn đã chọn ({visibleSelectedCount})
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="space-y-1 md:col-span-2">
            <label htmlFor="admin-qr-base-url" className="text-xs font-semibold text-stone-700">
              URL gốc cho mã QR (có thể đổi sang domain HTTPS production)
            </label>
            <input
              id="admin-qr-base-url"
              type="url"
              value={baseUrlInput}
              onChange={(event) => setBaseUrlInput(event.target.value)}
              placeholder="https://order.bepnha.vn"
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
            />
            {!baseUrlValidation.valid ? (
              <p role="alert" className="text-xs font-medium text-rose-700">
                {baseUrlValidation.message}
              </p>
            ) : null}
          </div>

          <div className="space-y-1">
            <label htmlFor="admin-qr-area-filter" className="text-xs font-semibold text-stone-700">
              Lọc theo khu vực
            </label>
            <select
              id="admin-qr-area-filter"
              value={areaFilter}
              onChange={(event) => setAreaFilter(event.target.value)}
              className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-amber-600"
            >
              <option value="ALL">Tất cả khu vực</option>
              <option value="NONE">Khu vực chung</option>
              {tablesData.areas.map((area) => (
                <option key={area.id} value={area.id}>
                  {area.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Printable QR Grid */}
      {printableTables.length === 0 ? (
        <div className="no-print rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
          Không có bàn đang hoạt động nào trong khu vực đã chọn.
        </div>
      ) : (
        <div className="qr-print-sheet">
          <div className="qr-print-grid grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {printableTables.map((table) => {
              const isSelected = selectedSet.has(table.id);
              const includeInPrint =
                singlePrintTableId !== null ? singlePrintTableId === table.id : isSelected;
              const guestUrl = baseUrlValidation.valid
                ? buildTableGuestQrUrl(baseUrlValidation.url, table.qrToken)
                : "";
              const dataUrl = qrDataUrls[table.id];

              return (
                <article
                  key={table.id}
                  className={`qr-print-card flex flex-col items-center rounded-2xl border p-5 text-center shadow-xs transition ${
                    isSelected
                      ? "border-amber-300 bg-white"
                      : "border-stone-200 bg-stone-50/70 opacity-70"
                  } ${includeInPrint ? "" : "print:hidden"}`}
                >
                  <div className="no-print mb-3 flex w-full items-center justify-between border-b border-stone-100 pb-2">
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleTableSelection(table.id)}
                        className="h-4 w-4 accent-amber-600"
                      />
                      <span>Chọn in</span>
                    </label>
                    <button
                      type="button"
                      disabled={!baseUrlValidation.valid || !dataUrl}
                      onClick={() => handlePrintSingle(table)}
                      className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                    >
                      In bàn này
                    </button>
                  </div>

                  <p className="text-xs font-bold uppercase tracking-wider text-amber-800">
                    {displayStoreName}
                  </p>
                  <p className="mt-0.5 text-xs text-stone-500">
                    {table.areaName ?? "Khu vực chung"} · {table.capacity} chỗ
                  </p>
                  <h3 className="mt-1 text-lg font-extrabold text-stone-900">
                    {table.name} ({table.code})
                  </h3>

                  <div className="my-3 flex h-48 w-48 items-center justify-center rounded-xl border border-stone-200 bg-white p-2">
                    {dataUrl ? (
                      <img
                        src={dataUrl}
                        alt={`Mã QR ${table.name} (${table.code})`}
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <span className="text-xs text-stone-400">
                        {baseUrlValidation.valid ? "Đang tạo QR..." : "URL gốc chưa hợp lệ"}
                      </span>
                    )}
                  </div>

                  <p className="text-sm font-semibold text-stone-900">Quét mã để gọi món</p>
                  {guestUrl ? (
                    <p className="mt-1 break-all font-mono text-[10px] text-stone-500">
                      {guestUrl}
                    </p>
                  ) : null}
                </article>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
