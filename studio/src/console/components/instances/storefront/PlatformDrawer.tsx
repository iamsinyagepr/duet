import { api } from '../../../../api/client';
import type { StorefrontBuild } from '../../../../api/types';
import { isDesktop, platform as host } from '../../../../platform';

export type Platform = 'web' | 'android' | 'ios';

/** A platform's builds: its own, and the ones from before builds were per platform. */
export function buildsFor(builds: StorefrontBuild[], platform: Platform): StorefrontBuild[] {
  return builds.filter((build) => build.platform === platform || (build.platform === 'all' && platform !== 'ios'));
}

/** Downloads one of a build's files: by GitHub's short-lived address, in the system browser on desktop. */
export async function openDownload(buildId: string, artifactId: number) {
  const { url } = await api.storefrontArtifact(buildId, artifactId);
  if (isDesktop()) await host().openExternal(url);
  else window.location.assign(url);
}
