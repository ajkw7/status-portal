import { getPublicBaseUrl } from "@/lib/base-url";
import { escapeXml, formatStatusLabel } from "@/lib/domain";
import {
  getPublicStatusSnapshot,
  listRecentIncidentUpdates,
} from "@/lib/queries";

export const dynamic = "force-dynamic";

const MAX_INCIDENT_UPDATES = 50;

interface FeedItem {
  /** Never changes, so that readers show each item as new exactly once. */
  guid: string;
  title: string;
  link: string;
  publishedAt: number;
  description: string;
}

function renderItem(item: FeedItem): string {
  return `<item>
      <title>${escapeXml(item.title)}</title>
      <link>${escapeXml(item.link)}</link>
      <guid isPermaLink="false">${escapeXml(item.guid)}</guid>
      <pubDate>${escapeXml(new Date(item.publishedAt).toUTCString())}</pubDate>
      <description>${escapeXml(item.description)}</description>
    </item>`;
}

export async function GET(request: Request) {
  const [snapshot, updates] = await Promise.all([
    getPublicStatusSnapshot(),
    listRecentIncidentUpdates(MAX_INCIDENT_UPDATES),
  ]);
  const baseUrl = getPublicBaseUrl(request);

  const items: FeedItem[] = [
    ...updates.map((update) => ({
      guid: `urn:status-portal:incident-update:${update.id}`,
      title: `[${formatStatusLabel(update.status)}] ${update.incidentTitle}`,
      link: `${baseUrl}/incidents/${encodeURIComponent(update.incidentId)}`,
      publishedAt: update.createdAt,
      description: update.message,
    })),
    ...snapshot.publishedPostmortems.map((pm) => ({
      guid: `urn:status-portal:postmortem:${pm.id}`,
      title: pm.title,
      link: `${baseUrl}/postmortems/${encodeURIComponent(pm.slug)}`,
      publishedAt: pm.publishedAt ?? Date.now(),
      description: pm.summary,
    })),
  ].sort((a, b) => b.publishedAt - a.publishedAt);

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Status Portal Updates</title>
    <link>${escapeXml(baseUrl)}</link>
    <description>Live service status, incident updates, and published postmortems.</description>
    <lastBuildDate>${escapeXml(new Date().toUTCString())}</lastBuildDate>
    ${items.map(renderItem).join("\n    ")}
  </channel>
</rss>`;

  return new Response(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
