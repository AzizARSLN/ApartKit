import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../lib/api";
import { useSummary, useUnitChoice } from "../lib/resident";
import { Badge, Body, Button, Card, Choice, Empty, ErrorText, Field, Heading, Row, Screen } from "../ui/kit";

type Parking = {
  spots: Array<{ id: number; termYear: number; spotNo: string; zoneType: string; plate: string | null }>;
  requests: Array<{ id: number; termYear: number; plate: string; requestedArea: string; status: string }>;
};

const AREA: Record<string, string> = { COVERED: "Kapalı otopark", OPEN: "Açık otopark" };
const REQUEST_STATUS: Record<string, { label: string; tone: "ok" | "wait" | "quiet" }> = {
  PENDING: { label: "Değerlendiriliyor", tone: "wait" },
  WAITLIST: { label: "Bekleme listesinde", tone: "wait" },
  APPROVED: { label: "Yer ayrıldı", tone: "ok" },
  REJECTED: { label: "Kabul edilmedi", tone: "quiet" },
};

export default function ParkingScreen() {
  const qc = useQueryClient();
  const summary = useSummary();
  const { unit, setId } = useUnitChoice(summary.data?.units);
  const query = useQuery({ queryKey: ["me", "parking"], queryFn: () => api<Parking>("/me/parking") });
  const nextYear = new Date().getFullYear() + 1;
  const [open, setOpen] = useState(false);
  const [plate, setPlate] = useState("");
  const [model, setModel] = useState("");
  const [vehicleType, setVehicleType] = useState("AUTOMOBILE");
  const [requestedArea, setRequestedArea] = useState("COVERED");
  const send = useMutation({
    mutationFn: () =>
      api("/me/parking-requests", {
        body: {
          unitId: unit!.id,
          termYear: nextYear,
          plate: plate.trim(),
          vehicleModel: model.trim() || undefined,
          vehicleType,
          requestedArea,
        },
      }),
    onSuccess: async () => {
      setOpen(false);
      setPlate("");
      setModel("");
      await qc.invalidateQueries({ queryKey: ["me", "parking"] });
    },
  });
  const years = [...new Set(query.data?.spots.map((p) => p.termYear))];

  return (
    <Screen query={query}>
      {years.length === 0 ? <Empty title="Size ayrılmış park yeri yok" /> : null}
      {years.map((year) => (
        <Card key={year}>
          {query.data!.spots
            .filter((p) => p.termYear === year)
            .map((p, i) => (
              <Row
                key={p.id}
                first={i === 0}
                icon="car-outline"
                title={`${p.spotNo} numaralı yer`}
                detail={[AREA[p.zoneType] ?? p.zoneType, `${year} yılı`, p.plate].filter(Boolean).join(", ")}
              />
            ))}
        </Card>
      ))}
      <Heading>{`${nextYear} yılı talebi`}</Heading>
      {query.data?.requests.length ? (
        <Card>
          {query.data.requests.map((r, i) => (
            <Row
              key={r.id}
              first={i === 0}
              title={r.plate}
              detail={`${AREA[r.requestedArea] ?? ""}, ${r.termYear}`}
              right={<Badge {...(REQUEST_STATUS[r.status] ?? { label: r.status, tone: "quiet" })} />}
            />
          ))}
        </Card>
      ) : (
        <Body muted>Yeni yılın planı yapılırken aracınızın dikkate alınması için talep bırakın.</Body>
      )}
      {open ? (
        <>
          {summary.data && summary.data.units.length > 1 && unit ? (
            <Choice
              label="Daire"
              options={summary.data.units.map((u) => ({ value: u.id, label: `Daire ${u.unitNo}` }))}
              value={unit.id}
              onChange={setId}
            />
          ) : null}
          <Field label="Plaka" value={plate} onChangeText={setPlate} autoCapitalize="characters" autoCorrect={false} maxLength={24} />
          <Field label="Marka ve model (isteğe bağlı)" value={model} onChangeText={setModel} maxLength={120} />
          <Choice
            label="Araç"
            options={[
              { value: "AUTOMOBILE", label: "Otomobil" },
              { value: "SUV", label: "SUV" },
              { value: "ELECTRIC", label: "Elektrikli" },
              { value: "MOTORCYCLE", label: "Motosiklet" },
              { value: "VAN", label: "Minibüs" },
            ]}
            value={vehicleType}
            onChange={setVehicleType}
          />
          <Choice
            label="İstediğiniz alan"
            options={[
              { value: "COVERED", label: "Kapalı" },
              { value: "OPEN", label: "Açık" },
            ]}
            value={requestedArea}
            onChange={setRequestedArea}
          />
          <ErrorText error={send.error} />
          <Button title="Talebi gönder" disabled={plate.trim().length < 5 || !unit} busy={send.isPending} onPress={() => send.mutate()} />
        </>
      ) : (
        <Button kind="quiet" icon="add" title="Araç için talep bırak" onPress={() => setOpen(true)} />
      )}
    </Screen>
  );
}
