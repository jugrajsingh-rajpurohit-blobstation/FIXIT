export type ManualSourceType =
  | 'upload'
  | 'finder_pdf'
  | 'ifixit'
  | 'archive_org'
  | 'web_guide';

export type ManualDocType = 'user' | 'service' | 'install' | 'other';

export type ManualStatus = 'queued' | 'processing' | 'ready' | 'failed';

export type ChunkType =
  | 'body'
  | 'procedure'
  | 'error_code'
  | 'safety'
  | 'spec_table';

export type CandidateStatus = 'found' | 'verified' | 'imported' | 'rejected';

export type ConversationStatus = 'open' | 'resolved' | 'archived';

export interface SectionRecord {
  id: string;
  user_id: string;
  name: string;
  icon: string;
  description: string | null;
  created_at: string;
}

export interface DeviceRecord {
  id: string;
  section_id: string;
  user_id: string;
  name: string;
  brand: string | null;
  model_number: string | null;
  normalized_model: string | null;
  serial_number: string | null;
  category: string | null;
  photo_url: string | null;
  notes: string | null;
  created_at: string;
}

export interface ManualRecord {
  id: string;
  device_id: string;
  user_id: string;
  source_type: ManualSourceType;
  title: string;
  source_url: string | null;
  storage_path: string | null;
  file_sha256: string | null;
  page_count: number;
  chunk_count: number;
  ocr_page_count: number;
  covered_models: string[];
  doc_type: ManualDocType;
  embedding_model: string;
  embedding_dims: number;
  status: ManualStatus;
  error_message: string | null;
  created_at: string;
}

export interface ManualCandidateRecord {
  id: string;
  device_id: string;
  user_id: string;
  url: string;
  domain: string;
  title: string;
  snippet: string | null;
  provider: string;
  heuristic_score: number;
  verified: boolean;
  verified_model_match: boolean;
  verification_notes: string | null;
  page_count: number | null;
  status: CandidateStatus;
  created_at: string;
}

export interface ConversationRecord {
  id: string;
  device_id: string;
  user_id: string;
  title: string;
  issue_summary: string | null;
  status: ConversationStatus;
  created_at: string;
  updated_at: string;
}

export interface CitationSource {
  kind: 'manual' | 'web' | 'ifixit';
  label: string;
  manual_id?: string;
  page_start?: number;
  page_end?: number;
  section_path?: string | null;
  url?: string;
  domain?: string;
  snippet?: string;
}

export interface MessageAttachment {
  type: 'image' | 'pdf';
  name: string;
  storage_path?: string;
  mime_type?: string;
}

export interface SolutionStep {
  step_number: number;
  title: string;
  instruction: string;
  source: 'manual' | 'web' | 'ifixit' | 'advisory';
  citation?: string;
  cited_page?: number | null;
  visual_type:
    | 'unplug'
    | 'unscrew'
    | 'remove_panel'
    | 'inspect'
    | 'multimeter'
    | 'clean'
    | 'replace_part'
    | 'reassemble'
    | 'test';
  visual_spec: {
    target: string;
    action_label: string;
    value_hint?: string;
  };
}

export interface StructuredSolution {
  safety_warnings: string[];
  recommend_professional: boolean;
  professional_reason?: string;
  diagnosis_summary: Array<{
    cause: string;
    likelihood: 'high' | 'medium' | 'low';
    explanation: string;
  }>;
  tools_required: string[];
  steps: SolutionStep[];
  needed_parts: Array<{
    name: string;
    part_number?: string;
    reason: string;
    estimated_price?: string;
  }>;
  mermaid_flowchart?: string;
  confidence: 'high' | 'medium' | 'low';
  not_in_manual: string[];
}

export interface MessageRecord {
  id: string;
  conversation_id: string;
  user_id: string;
  role: 'user' | 'assistant' | 'system';
  content_markdown: string;
  structured_solution: StructuredSolution | null;
  sources: CitationSource[];
  attachments: MessageAttachment[];
  created_at: string;
}

export interface PartOffer {
  title: string;
  price?: string;
  currency?: string;
  store: string;
  url: string;
  image_url?: string;
  condition?: string;
  source_api: 'ebay' | 'serper' | 'deeplink';
}

export interface SavedPartRecord {
  id: string;
  device_id: string;
  user_id: string;
  part_name: string;
  part_number: string | null;
  notes: string | null;
  offers: PartOffer[];
  created_at: string;
}
