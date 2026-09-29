export function voteDelta(value: "UP" | "DOWN") {
  return value === "UP" ? 1 : -1;
}

export function hotScore(score: number, createdAt: Date): number {
  const order = Math.log10(Math.max(Math.abs(score), 1));
  const sign = score > 0 ? 1 : score < 0 ? -1 : 0;
  const seconds = createdAt.getTime() / 1000 - 1_134_028_800;
  return Number((sign * order + seconds / 45_000).toFixed(7));
}
