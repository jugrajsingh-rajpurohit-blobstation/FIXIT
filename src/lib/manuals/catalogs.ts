import { getCachedSearch, setCachedSearch } from "@/lib/search/cache";
import { env } from "@/lib/env";

export interface CatalogCandidate {
  url: string;
  domain: string;
  title: string;
  snippet: string;
  provider: "ifixit" | "archive_org";
  guideId?: number;
}

export interface IFixitGuideDetail {
  guideid: number;
  title: string;
  url: string;
  summary: string;
  tools: string[];
  parts: string[];
  steps: Array<{
    number: number;
    title: string;
    lines: string[];
  }>;
}

const USER_AGENT = `ManualMateAI/1.0 (+${env.appUrl})`;

export async function searchIFixitCatalog(
  query: string,
): Promise<CatalogCandidate[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const cached = await getCachedSearch<CatalogCandidate[]>(
    "ifixit",
    trimmed,
    168,
  );
  if (cached) return cached;

  try {
    const endpoint = `https://www.ifixit.com/api/2.0/suggest/${encodeURIComponent(trimmed)}?doctypes=device,guide`;
    const res = await fetch(endpoint, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(7000),
    });

    if (!res.ok) return [];
    const json = (await res.json()) as {
      results?: Array<{
        dataType?: string;
        guideid?: number;
        title?: string;
        display_title?: string;
        url?: string;
        summary?: string;
      }>;
    };

    const out: CatalogCandidate[] = (json.results ?? [])
      .filter((r) => r.url)
      .slice(0, 6)
      .map((r) => ({
        url: r.url!,
        domain: "ifixit.com",
        title: r.title || r.display_title || "iFixit Guide",
        snippet:
          r.summary ||
          `iFixit ${r.dataType ?? "repair"} resource (CC BY-NC-SA)`,
        provider: "ifixit" as const,
        guideId: r.guideid,
      }));

    if (out.length > 0) {
      await setCachedSearch("ifixit", trimmed, out);
    }
    return out;
  } catch {
    return [];
  }
}

export async function fetchIFixitGuideDetail(
  guideId: number,
): Promise<IFixitGuideDetail | null> {
  try {
    const res = await fetch(
      `https://www.ifixit.com/api/2.0/guides/${guideId}`,
      {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!res.ok) return null;

    const json = (await res.json()) as {
      guideid: number;
      title: string;
      url: string;
      summary?: string;
      tools?: Array<{ text?: string }>;
      parts?: Array<{ text?: string }>;
      steps?: Array<{
        orderby?: number;
        title?: string;
        lines?: Array<{ text_raw?: string }>;
      }>;
    };

    return {
      guideid: json.guideid,
      title: json.title,
      url: json.url,
      summary: json.summary ?? "",
      tools: (json.tools ?? []).map((t) => t.text ?? "").filter(Boolean),
      parts: (json.parts ?? []).map((p) => p.text ?? "").filter(Boolean),
      steps: (json.steps ?? []).map((s, idx) => ({
        number: s.orderby ?? idx + 1,
        title: s.title || `Step ${idx + 1}`,
        lines: (s.lines ?? []).map((l) => l.text_raw ?? "").filter(Boolean),
      })),
    };
  } catch {
    return null;
  }
}

export async function searchInternetArchiveManuals(
  brand: string | null | undefined,
  model: string,
): Promise<CatalogCandidate[]> {
  const qParts = ["mediatype:texts"];
  const terms = [brand, model].filter(Boolean).join(" ").trim();
  if (!terms) return [];
  qParts.push(`(${terms}) AND (manual OR "user guide" OR "service manual")`);
  const queryStr = qParts.join(" AND ");

  const cached = await getCachedSearch<CatalogCandidate[]>(
    "archive_org",
    queryStr,
    168,
  );
  if (cached) return cached;

  try {
    const searchUrl = new URL("https://archive.org/advancedsearch.php");
    searchUrl.searchParams.set("q", queryStr);
    searchUrl.searchParams.append("fl[]", "identifier");
    searchUrl.searchParams.append("fl[]", "title");
    searchUrl.searchParams.append("fl[]", "description");
    searchUrl.searchParams.set("rows", "4");
    searchUrl.searchParams.set("output", "json");

    const res = await fetch(searchUrl, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];

    const json = (await res.json()) as {
      response?: {
        docs?: Array<{
          identifier?: string;
          title?: string;
          description?: string | string[];
        }>;
      };
    };

    const docs = json.response?.docs ?? [];
    const candidates: CatalogCandidate[] = [];

    for (const doc of docs.slice(0, 3)) {
      if (!doc.identifier) continue;
      // Fetch metadata to find direct PDF file
      const metaRes = await fetch(
        `https://archive.org/metadata/${encodeURIComponent(doc.identifier)}`,
        {
          headers: { "User-Agent": USER_AGENT },
          signal: AbortSignal.timeout(6000),
        },
      ).catch(() => null);

      if (!metaRes || !metaRes.ok) continue;
      const meta = (await metaRes.json()) as {
        files?: Array<{ name?: string; format?: string }>;
      };

      const pdfFile = (meta.files ?? []).find((f) =>
        f.name?.toLowerCase().endsWith(".pdf"),
      );
      if (!pdfFile?.name) continue;

      const desc = Array.isArray(doc.description)
        ? doc.description.join(" ")
        : (doc.description ?? "");

      candidates.push({
        url: `https://archive.org/download/${encodeURIComponent(doc.identifier)}/${encodeURIComponent(pdfFile.name)}`,
        domain: "archive.org",
        title: doc.title || pdfFile.name,
        snippet: desc.slice(0, 220) || "Internet Archive manual PDF",
        provider: "archive_org",
      });
    }

    if (candidates.length > 0) {
      await setCachedSearch("archive_org", queryStr, candidates);
    }

    return candidates;
  } catch {
    return [];
  }
}
