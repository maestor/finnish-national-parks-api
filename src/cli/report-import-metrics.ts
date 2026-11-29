export const reportImportMetrics = (title: string, metrics: Record<string, number>) => {
  const entries = Object.entries(metrics).map(([label, value]) => `${label}=${Math.round(value)}`);
  console.log(`${title}: ${entries.join(', ')}.`);
};
