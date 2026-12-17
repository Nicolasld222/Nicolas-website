export const AU_KM = 149_597_870.7;
export const LY_KM = 9_460_730_472_580.8;

const formatters = new Map<number, Intl.NumberFormat>();

function format(value: number, digits: number): string {
  let formatter = formatters.get(digits);
  if (!formatter) {
    formatter = new Intl.NumberFormat('es', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
      // Agrupa también los números de 4 cifras (1.344) para que todo se lea igual
      useGrouping: 'always',
    });
    formatters.set(digits, formatter);
  }
  return formatter.format(value);
}

/** Convierte kilómetros en el texto más legible: km, unidades astronómicas o años luz */
export function formatDistance(km: number): string {
  if (km < 0.1 * AU_KM) return `${format(km, 0)} km`;
  const au = km / AU_KM;
  if (au < 6_000) return `${format(au, au < 100 ? 1 : 0)} UA`;
  const ly = km / LY_KM;
  return `${format(ly, ly < 10 ? 2 : 0)} años luz`;
}
