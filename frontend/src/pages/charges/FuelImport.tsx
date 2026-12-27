import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Drawer, Field } from "../../components/Drawer";
import { FormError } from "../../components/ui";
import { apiUpload, formatMoney } from "../../lib/api";
import { periodLabel } from "../../lib/dates";

type ImportPreview = {
  createCount: number;
  updateCount: number;
  skipCount: number;
  applyTotal: string;
  rows: Array<{
    rowNumber: number;
    unitNo: string;
    amount: string;
    action: "CREATE" | "UPDATE" | "SKIP";
    reason: string | null;
  }>;
};

const ACTIONS = { CREATE: "Eklenecek", UPDATE: "Güncellenecek", SKIP: "Atlanacak" } as const;

export function FuelImport({
  siteId,
  period,
  onClose,
  onDone,
}: {
  siteId: number;
  period: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);

  const formData = () => {
    if (!file) throw new Error("Önce Excel dosyasını seçin.");
    const form = new FormData();
    // Alanlar dosyadan önce gelmeli: sunucu, dosyaya kadar okunan alanları görür.
    form.append("siteId", String(siteId));
    form.append("period", period);
    form.append("file", file);
    return form;
  };

  const preview = useMutation({
    mutationFn: async () => apiUpload<ImportPreview>("/billing/yakit/import/preview", formData()),
  });
  const apply = useMutation({
    mutationFn: async () =>
      apiUpload<{ createdCount: number; updatedCount: number; totalAmount: string }>(
        "/billing/yakit/import",
        formData(),
      ),
    onSuccess: async (res) => {
      await qc.invalidateQueries();
      onDone(
        `Yakıt aktarıldı: ${res.createdCount} daire eklendi, ${res.updatedCount} daire güncellendi, toplam ${formatMoney(res.totalAmount)}.`,
      );
    },
  });
  const applicable = (preview.data?.createCount ?? 0) + (preview.data?.updateCount ?? 0);

  return (
    <Drawer title="Yakıt tutarlarını aktar" subtitle={periodLabel(period)} onClose={onClose}>
      <Field label="Excel dosyası" hint="“Daire No” ve “Yakıt Tutarı” sütunları olmalı (.xlsx veya .xls).">
        <input
          className="input"
          type="file"
          accept=".xlsx,.xls"
          data-autofocus
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            preview.reset();
            apply.reset();
          }}
        />
      </Field>
      <FormError error={preview.error ?? apply.error} />
      {preview.data ? (
        <>
          <p className="text-sm">
            {preview.data.createCount} daire eklenecek, {preview.data.updateCount} daire güncellenecek,{" "}
            {preview.data.skipCount} satır atlanacak. Toplam <strong>{formatMoney(preview.data.applyTotal)}</strong>
          </p>
          <div className="table-wrap max-h-80">
            <table className="data plain">
              <thead>
                <tr>
                  <th>Daire</th>
                  <th className="money">Yakıt</th>
                  <th>Sonuç</th>
                </tr>
              </thead>
              <tbody>
                {preview.data.rows.map((row) => (
                  <tr key={row.rowNumber}>
                    <td>{row.unitNo}</td>
                    <td className="money">{formatMoney(row.amount)}</td>
                    <td className="wrap">
                      {ACTIONS[row.action]}
                      {row.reason ? <small className="muted block">{row.reason}</small> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button
            className="btn"
            type="button"
            disabled={applicable === 0 || apply.isPending}
            onClick={() => apply.mutate()}
          >
            {apply.isPending ? "Aktarılıyor…" : `${applicable} dairenin yakıtını aktar`}
          </button>
        </>
      ) : (
        <button className="btn" type="button" disabled={!file || preview.isPending} onClick={() => preview.mutate()}>
          {preview.isPending ? "Dosya okunuyor…" : "Dosyayı kontrol et"}
        </button>
      )}
    </Drawer>
  );
}
