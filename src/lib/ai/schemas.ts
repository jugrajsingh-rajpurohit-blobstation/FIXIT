import { z } from 'zod';

export const nameplateExtractionSchema = z.object({
  brand: z.string().nullable().describe('Manufacturer or brand name printed on the label'),
  model_number: z
    .string()
    .nullable()
    .describe('Exact model or catalog number printed on the nameplate'),
  serial_number: z
    .string()
    .nullable()
    .describe('Serial number if visible on the label'),
  product_type: z
    .string()
    .nullable()
    .describe('Device type such as Front-Load Washing Machine, Ceiling Fan, Air Compressor'),
  suggested_name: z
    .string()
    .describe('Concise friendly name for this device, e.g., LG Front-Load Washer'),
  confidence: z.enum(['high', 'medium', 'low']),
});

export type NameplateExtraction = z.infer<typeof nameplateExtractionSchema>;

export const documentProfileSchema = z.object({
  doc_type: z.enum(['user', 'service', 'install', 'other']),
  product_type: z.string().nullable(),
  brand: z.string().nullable(),
  covered_models: z
    .array(z.string())
    .describe('All model numbers or series identifiers listed in the opening pages'),
});

export type DocumentProfile = z.infer<typeof documentProfileSchema>;

export const queryAnalysisSchema = z.object({
  standalone_question: z
    .string()
    .describe('Self-contained question resolved using recent conversation turns'),
  error_codes: z
    .array(z.string())
    .describe('Any error codes mentioned, e.g., OE, E20, F5'),
  part_numbers: z
    .array(z.string())
    .describe('Any part numbers or OEM codes mentioned'),
  symptoms: z
    .array(z.string())
    .describe('Observable symptoms, e.g., will not drain, humming noise'),
  is_how_to: z.boolean().describe('True if asking how to operate, reset, install, or repair'),
  search_variants: z
    .array(z.string())
    .min(1)
    .max(3)
    .describe('2 to 3 search query variants combining symptom wording, formal manual terminology, and codes'),
});

export type QueryAnalysis = z.infer<typeof queryAnalysisSchema>;

export const rerankResultSchema = z.object({
  ranked_indices: z
    .array(
      z.object({
        index: z.number().int().min(0),
        relevance: z.number().min(0).max(10),
      })
    )
    .describe('Top most relevant chunk indices scored 0-10'),
});

export const structuredSolutionSchema = z.object({
  safety_warnings: z
    .array(z.string())
    .describe('Critical safety steps such as unplugging power, shutting off water/gas, capacitor discharge'),
  recommend_professional: z
    .boolean()
    .describe('True if repair involves sealed refrigerant, live mains panel, gas lines, or extreme risk'),
  professional_reason: z.string().optional(),
  diagnosis_summary: z
    .array(
      z.object({
        cause: z.string(),
        likelihood: z.enum(['high', 'medium', 'low']),
        explanation: z.string(),
      })
    )
    .describe('Most likely causes ordered by likelihood'),
  tools_required: z.array(z.string()),
  steps: z.array(
    z.object({
      step_number: z.number().int().positive(),
      title: z.string(),
      instruction: z.string(),
      source: z.enum(['manual', 'web', 'ifixit', 'advisory']),
      citation: z
        .string()
        .optional()
        .describe('Source tag like [Manual p.14] or [Web: ifixit.com]'),
      cited_page: z.number().int().positive().nullable().optional(),
      visual_type: z.enum([
        'unplug',
        'unscrew',
        'remove_panel',
        'inspect',
        'multimeter',
        'clean',
        'replace_part',
        'reassemble',
        'test',
      ]),
      visual_spec: z.object({
        target: z.string().describe('Part or area acted on, e.g., Drain filter cover'),
        action_label: z.string().describe('Short visual action phrase'),
        value_hint: z.string().optional().describe('Optional measurement like 120V or 20-30 Ohms'),
      }),
    })
  ),
  needed_parts: z.array(
    z.object({
      name: z.string(),
      part_number: z.string().optional(),
      reason: z.string(),
      estimated_price: z.string().optional(),
    })
  ),
  mermaid_flowchart: z
    .string()
    .optional()
    .describe('Valid Mermaid flowchart TD syntax showing the diagnostic decision tree without HTML tags'),
  confidence: z.enum(['high', 'medium', 'low']),
  not_in_manual: z
    .array(z.string())
    .describe('Specific requested details or repair steps absent from the uploaded manual'),
});

export type StructuredSolutionOutput = z.infer<typeof structuredSolutionSchema>;
