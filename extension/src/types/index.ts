export type ValidationState = "good" | "warning" | "bad";

export type ValidatorType =
  | "hard_news"
  | "sports"
  | "entertainment"
  | "opinion"
  | "general_news"
  | "science_tech";

export type ConfidenceLevel =
  | "very_low"
  | "low"
  | "moderate"
  | "high"
  | "very_high"
  | string;

export type HighlightStatus =
  | "corroborated"
  | "unverified"
  | "contradicted"
  | "framing";

export type FetchStatus = "full_text" | "metadata_only" | "grounded_search" | string;

export type EvidenceStrength = "strong" | "moderate" | "limited" | string;

export type Category = {
  category: string;
  subcategory: string;
  subcategory_confidence?: number;
  confidence?: number;
  all_scores?: Record<string, number>;
  method?: string;
  model?: string | null;
  note?: string | null;
};

export type KeySignal = {
  key: string;
  label: string;
  value: number | string | boolean | null;
  level: ValidationState;
  detail: string;
};

export type EvidenceSource = {
  label: string;
  source: string;
  title: string | null;
  snippet?: string | null;
  similarity_to_original: number | null;
  supports?: boolean | null;
  tone?: string | null;
  word_count?: number | null;
  fetch_status?: FetchStatus;
  evidence_strength?: EvidenceStrength;
  extraction_method?: string;
};

export type ClaimMatch = {
  claim?: string;
  quote?: string | null;
  claim_a?: string;
  claim_b?: string;
  text?: string;
  source?: string | null;
  source_url?: string | null;
  source_a?: string;
  source_b?: string;
  similarity?: number | null;
  note?: string | null;
};

export type EntityDiscrepancy = {
  type: string;
  entity?: string | null;
  article_value?: string | null;
  source_value?: string | null;
  severity?: string;
  note?: string;
  [key: string]: unknown;
};

export type MissingContextItem = {
  topic: string;
  detail: string;
  importance: "high" | "medium" | "low" | string;
  source_label?: string | null;
  source_url?: string | null;
};

export type HeadlineCheck = {
  headline?: string | null;
  alignment_score?: number | null;
  status: "aligned" | "exaggerated" | "misleading" | "unavailable" | string;
  explanation?: string | null;
};

export type XRayHighlight = {
  id: string;
  quote: string;
  status: HighlightStatus;
  label: string;
  explanation: string;
  confidence: number;
  source_title?: string | null;
  source_url?: string | null;
};

export type PublicationTimelineItem = {
  label: string;
  source: string;
  publish_date: string | null;
  position: number | null;
  gap_from_previous_minutes: number | null;
  gap_from_previous_label: string | null;
};

export type ProgressStep = {
  step: string;
  status: "pending" | "running" | "done" | "failed" | string;
  detail: string | null;
  ts?: string | null;
};

export type ValidationResponse = {
  status: "done" | "failed" | "skipped" | string;
  validator: ValidatorType | string;
  url: string;
  score: number;
  verdict: string;
  confidence_level: ConfidenceLevel;
  summary: string;
  badges: string[];
  key_signals: KeySignal[];
  category: Category;
  source_strategy?: string;

  details: {
    analyzed_at?: string;
    pipeline_engine?: Record<string, string>;
    cached?: boolean;

    original: {
      source: string;
      title: string | null;
      author?: string | null;
      publish_date?: string | null;
      tone: string | null;
      word_count: number | null;
      core_message: string | null;
      hedge_analysis?: Record<string, unknown> | null;
    };

    sources: EvidenceSource[];

    claim_comparison?: {
      summary: string | null;
      corroboration_score: number | null;
      corroborated: ClaimMatch[];
      contradicted: ClaimMatch[];
      unique: ClaimMatch[];
    };

    entity_consistency?: {
      discrepancies?: EntityDiscrepancy[];
      consistency_score?: number | null;
      summary?: string | null;
    };

    missing_context?: MissingContextItem[];
    headline_check?: HeadlineCheck;
    xray_highlights?: XRayHighlight[];

    publication_timeline?: {
      summary?: string | null;
      coordination?: {
        is_suspicious?: boolean;
        pattern?: string;
        note?: string;
      } | null;
      timeline: PublicationTimelineItem[];
    };

    narrative?: {
      verdict: string | null;
      overall_similarity: number | null;
      shared_message: string | null;
      alignment: string | null;
      divergence_points: string[];
      pairwise_scores?: Record<string, number>;
    };

    progress?: ProgressStep[];
  };

  error?: string | null;
};
