export interface WarshAyahMap {
  schema: number;
  mapping: Record<string, number>;
}

/** Resolve a provider ayah to its verse in the 6,214-verse Warsh corpus. */
export const resolveWarshAyah = (
  map: WarshAyahMap,
  surah: number,
  providerAyah: number
): number | null => map.mapping[`${surah}:${providerAyah}`] ?? null;
