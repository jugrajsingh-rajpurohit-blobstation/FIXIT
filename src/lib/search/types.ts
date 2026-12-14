export interface SearchResultItem {
  title: string;
  url: string;
  snippet: string;
  rawContent?: string;
  provider: string;
}

export interface SearchProvider {
  id: 'google_pse' | 'tavily' | 'serper' | 'duckduckgo';
  isConfigured(): boolean;
  search(query: string, maxResults?: number): Promise<SearchResultItem[]>;
}
