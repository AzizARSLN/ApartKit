import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

export type UnitOption = { id: number; unitNo: string; blockName: string | null };

/** API sayfa başına en çok 200 daire verir; büyük sitelerde hepsi toplanır. */
export async function fetchAllUnits(siteId: number): Promise<UnitOption[]> {
  const items: UnitOption[] = [];
  for (let page = 1; ; page += 1) {
    const res = await api<{ items: UnitOption[]; totalPages: number }>(
      `/sites/${siteId}/units?pageSize=200&page=${page}`,
    );
    items.push(...res.items);
    if (page >= res.totalPages) return items;
  }
}

export function useUnits(siteId: number | undefined) {
  return useQuery({
    queryKey: ["units-all", siteId],
    enabled: !!siteId,
    queryFn: () => fetchAllUnits(siteId!),
  });
}

export function unitLabel(unit: { unitNo: string; blockName?: string | null }): string {
  return unit.blockName ? `${unit.blockName}, Daire ${unit.unitNo}` : `Daire ${unit.unitNo}`;
}
