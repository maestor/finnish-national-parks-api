import type { reconcileParkAreas } from '../importer/reconcile-park-areas.js';

export const reportParkAreaLinks = (
  links: Awaited<ReturnType<typeof reconcileParkAreas>>,
  dryRun = false
) => {
  for (const { areaSlug, mainParkSlug } of links) {
    console.log(`${areaSlug} → ${mainParkSlug}`);
  }
  if (links.length) {
    const parkSlugs = [
      ...new Set(links.flatMap(({ areaSlug, mainParkSlug }) => [areaSlug, mainParkSlug]))
    ];
    console.log(
      `${dryRun ? 'After applying, expire' : 'Expire'} these park pages: ${JSON.stringify({ parkSlugs })}`
    );
  }
};
